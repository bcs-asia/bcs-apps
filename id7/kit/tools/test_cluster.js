'use strict';

// BCS CLUSTER (apps/bcs_cluster_theme) without a car: the decoding, when the cluster is ours, the cluster's scene against a
// stand-in renderer (tools/cluster_preview/fake_render.js) and, where it was built (make -C native/bcs-nav-render
// build/host/host_service), against the real one; then the built app (python3 kit/tools/build.py bcs_cluster_theme) in the
// stubbed head unit. SHOTS=<folder> keeps the pages' pictures.
//   node kit/tools/test_cluster.js

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..'), A = path.join(ROOT, 'apps', 'bcs_cluster_theme');
const D = require(path.join(A, 'data')), M = require(path.join(A, 'model')), T = require(path.join(A, 'themes'));
const ALL = T.ORDER.concat(T.HELD);
const { ClusterScene, HOLD_MS, INTRO_MS, ART, mapPart, layOut, fit, fonts, clock } = require(path.join(A, 'scene'));
const HD = require(path.join(A, 'hud_designs'));
const { HudScene, fitHud } = require(path.join(A, 'hud_scene')), { HudFeed } = require(path.join(A, 'feeds'));
const { FEED_BASE } = require(path.join(A, 'store_lock'));
const fake = require(path.join(ROOT, 'tools', 'cluster_preview', 'fake_render'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const e = Date.now() + (ms || 4000); while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-cluster-')), S = (n) => path.join(dir, n);
const VAL = { fresh: true, moving: false, speed: 0, speedUnit: 'km/h', gear: 'P', mode: 'comfort', rpm: 750, oilC: 90, coolantC: 88, gearboxC: 70, kw: 5, oil: 90, coolant: 88, gearbox: 70, tempUnit: '\u00b0C', power: 7, powerUnit: 'PS', gLat: 0, gLong: 0, gOk: true, peak: 0 };
const NAV = { live: true, msg: '', sub: '', card: null }, MEDIA = { title: 'Song', artist: 'Band', plain: true, pos: 5, dur: 60, art: null };
const QUIET = { info() {}, warn(m) { throw new Error(m); } };

(async () => {
    /* ---------- no shader takes a name the renderer keeps for itself: the car would not draw it ---------- */
    fs.readdirSync(A).filter((n) => /[.]js$/.test(n)).forEach((n) => { const m = /uniform\s+(?!mat4)\w+\s+u_(mvp|mv|m|v|p|normal)\s*[;\[]/.exec(fs.readFileSync(path.join(A, n), 'utf8')); assert.ok(!m, n + ': ' + (m && m[0])); });
    /* ---------- the revs' movement (glide.js) ---------- */
    {
        const { Glide } = require(path.join(A, 'glide')), real = Date.now; let T = 1e6; Date.now = () => T;
        const way = (t) => t < 200 ? 0.1 : t < 1700 ? 0.1 + 0.75 * (t - 200) / 1500 : t < 1850 ? 0.85 - 0.25 * (t - 1700) / 150 : 0.6;
        [20, 50, 100, 200].forEach((gap) => {
            const g = new Glide({ setValue() {}, sock: null }), v = { ref: 1 }, t0 = T; g.pump = () => {};
            let next = 0, last = null, still = 0, worst = 0, top = 0;
            for (let n = 0; n < 240; n++) {
                const t = n * 1000 / 60;
                while (next <= t && next <= 3000) { T = t0 + next; g.chase(v, way(next)); next += gap; }
                T = t0 + t; g.step();
                const x = v.is[0]; top = Math.max(top, x);
                if (t > 500 && t < 1650) { if (Math.abs(x - last) < 0.002) still++; worst = Math.max(worst, way(t) - x); }
                last = x;
            }
            assert.strictEqual(still, 0, gap + ' ms between readings: never stands still while the revs climb');
            assert.ok(worst < 0.5 * gap / 1000 + 0.012, gap + ': close behind the car: ' + worst); assert.ok(top < 0.905, gap + ': no swinging past: ' + top);
            assert.ok(Math.abs(v.is[0] - 0.6) < 1e-4 && !g.on.size, gap + ': ends on the reading, and nothing is sent any more');
            T += 10000;
        });
        // readings that come unevenly, late by up to most of their distance: up is up, the bar never turns round
        [50, 100, 150].forEach((gap) => {
            const g = new Glide({ setValue() {}, sock: null }), v = { ref: 1 }, t0 = T; g.pump = () => {}; let n = 0, last = null, seed = 7;
            const at = (i) => { seed = seed * 16807 % 2147483647; return i * gap + 0.8 * gap * seed / 2147483647; }; let due = at(0);
            for (let i = 0; i < 100; i++) { const t = i * 1000 / 60; while (due <= t) { T = t0 + due; g.chase(v, way(n * gap)); due = at(++n); } T = t0 + t; if (n) g.step(); if (last !== null && t > 500) assert.ok(v.is[0] >= last - 1e-4, gap + ': the bar turned round at ' + Math.round(t)); last = v.is ? v.is[0] : null; }
            T += 10000;
        });
        // a long job in between: the values go on
        { const { breathe } = require(path.join(A, 'glide')), g = new Glide({ setValue() { sent++; }, sock: null }), v = { ref: 1 }; let sent = 0; g.pump = () => {}; g.play(v, '0:0 1000:1'); const n = sent; for (let i = 0; i < 50; i++) { T += 5; breathe(); } assert.ok(sent - n >= 12 && sent - n <= 20, 'about 60 a second: ' + (sent - n)); g.stop(); }
        Date.now = real;
        console.log('ok   the revs: one movement between readings 20 to 200 ms apart, none past the car\'s, at rest nothing is sent');
    }

    /* ---------- the car's values ---------- */
    assert.deepStrictEqual([0, 64, 6400, 65535, null].map(D.speedOf), [0, 1, 100, null, null]);
    assert.deepStrictEqual([0, 0.5, 50, 100, null].map(D.dashSpeed), [0, 0, 53, 104, null], 'as BCS NAV: never under the real speed');
    for (let k = 1; k < 300; k++) assert.ok(D.dashSpeed(k) >= k, 'never under the real speed: ' + k);
    assert.ok(Math.abs(D.gOf(32500)) < 1e-9 && Math.abs(D.gOf(32500 + 4903) - 1) < 0.001 && D.gOf(65535) === null, 'the g scale');
    assert.deepStrictEqual([['P', 0], ['R', -1], ['N', 0], ['D', 3], ['D', 0], [undefined, 4]].map((x) => D.gearText(x[0], x[1])), ['P', 'R', 'N', 'D3', 'D', '']);
    assert.strictEqual(D.gearText('D', 4, 'M'), 'M4'); assert.strictEqual(D.gearText('D', 2, 'S'), 'S2');
    assert.deepStrictEqual([2, 5, 8, 10, 'SPORT_PLUS', 'ECO_PRO', 'COMFORT', 'x'].map(D.driveModeOf), ['sport', 'comfort', 'eco', 'comfort', 'sport', 'eco', 'comfort', null]);
    {
        let bc = 0;
        const c = new D.CarData({ onBc: () => bc++ });
        c.stalk(0x40); c.stalk(0); c.stalk(0x04); c.stalk(0);
        assert.strictEqual(bc, 1, 'a tap of the BC button; flash to pass is none');
        c.selection(3); c.selection(3); c.selection(4); c.stalk(0x40); c.stalk(0);
        assert.strictEqual(bc, 2, 'the cluster\'s selection, once known, counts alone');
        c.speed(6400);
        const u = { speed: 'auto', temp: 'auto', power: 'ps' };
        assert.strictEqual(c.now(u).speed, 104); assert.strictEqual(c.now(Object.assign({}, u, { speed: 'mph' })).speed, 65);
        assert.strictEqual(c.now(u, Date.now() + 5000).fresh, false, 'moving and not heard of: stale');
        c.units({ unitOfMeasurementTemperature: 2, unitOfMeasurementDistance: 2 }); c.oil = 100;
        assert.deepStrictEqual([c.now(u).oil, c.now(u).tempUnit, c.now(u).speedUnit], [212, '\u00b0F', 'mph'], 'the car\'s own units');
        assert.deepStrictEqual([c.now({ speed: 'kmh', temp: 'c', power: 'kw' }).oil, c.now({ speed: 'kmh', temp: 'c', power: 'kw' }).speedUnit], [100, 'km/h']);
        assert.deepStrictEqual([0, 34, 255, undefined].map(D.litresOf), [0, 34, null, null]);
        { const u2 = Object.assign({ tank: 68 }, u); assert.strictEqual(c.now(u2).fuel, null, 'no fuel said: none shown'); let H = {}; c.start({ signals: { watch: async (i, n, h, l, o) => { Object.assign(H, h); if (h.statusRangeTankStatus) assert.ok(o.pollMs >= 5000 && !h.statusKombiSelection); return {}; } } }); H.statusRangeTankStatus({ range: 156, fluidLevelFuelTank: 17, mileageKilometre: 2708 }); assert.deepStrictEqual([c.now(u2).fuelL, c.now(u2).fuel], [17, 0.25]); assert.deepStrictEqual([c.now(u2).range, c.now(u2).odo, c.now(u2).farUnit, c.now(u2).use], [97, 1683, 'mi', null]); H.statusBordcomputerAverage({ consumptionAverage1BC1: 98, statusUnitOfMeasurementConsumptionBC: 1 }); assert.deepStrictEqual(c.now(u2).use, ['9.8', 'L/100 km', 0.49]); assert.strictEqual(D.consumptionOf(4095, 1), null);
          // the records since factory: another record is not taken for it; miles as the car counts them
          assert.ok(!c.now(u2).factory && c.now(u2).trip === null); H.statusBordcomputerTravelData({ wayPassed: 42 }); assert.strictEqual(c.now(Object.assign({}, u2, { speed: 'kmh' })).trip, '42');
          assert.strictEqual(D.factoryOf({ bcData3: [{ resetOption: 4, counterDistance: 342, consumptionCombustionAverageDigit: 81 }] }), null);
          H.bcDataAll({ bcUnits: { averageConsumptionCombustion: 1 }, bcData3: [{ resetOption: 4, counterDistance: 342, consumptionCombustionAverageDigit: 81 }, { resetOption: 5, counterDistance: 27080, consumptionCombustionAverageDigit: 104 }] });
          { const n = c.now(Object.assign({}, u2, { speed: 'kmh' })); assert.deepStrictEqual([n.factory, n.use, n.trip], [true, ['10.4', 'L/100 km', 0.52], '2708.0']); }
          assert.ok(Math.abs(D.factoryOf({ bcUnits: { tachoDigital: 2 }, bcData: [{ resetOption: 'LONGTERM', counterDistance: 100 }] }).km - 16.09344) < 1e-9);
          assert.strictEqual(c.now(u2).clock, null); assert.strictEqual(c.now(u2).outside, null, 'not said: BMW\'s own stays');
          { const at = Date.UTC(2026, 11, 24, 6, 2, 40); assert.strictEqual(D.clockOf(2026, 12, 24, 14, 2, 0, at), 8 * 3600000, 'a minute without its seconds: the zone, to the second'); assert.strictEqual(D.clockOf(2026, 12, 24, 14, 9, 0, at), 8 * 3600000 + 380000, 'a clock set by hand'); assert.strictEqual(D.clockOf(65535, 255, 255, 255, 255, 255, at), null); }
          { const n = Date.now(), z = new Date(n + 8 * 3600000); H.current({ date: { year: 2020, month: 1, day: 1 }, time: { hour: 1, minute: 1, second: 0 } }); H.statusShowTimeDate({ displayDateYear: z.getUTCFullYear(), displayDateMonth: z.getUTCMonth() + 1, displayDateDay: z.getUTCDate(), displayHour: z.getUTCHours(), displayMinute: z.getUTCMinutes(), displaySecond: z.getUTCSeconds() }); H.statusShowTimeDate({ statusDisplayClockTimeDate: 15 }); assert.strictEqual(c.now(u2, n).clock, z.toISOString().slice(11, 16)); }
          H.ExteriorTemperature({ temperatureExterior: 140 }); assert.strictEqual(c.now(Object.assign({}, u2, { temp: 'c' })).outside, '+30.0'); H.ExteriorTemperature({ temperatureExterior: 255 }); H.ExteriorTemperature({ temperatureExterior: 71 }); assert.strictEqual(c.now(Object.assign({}, u2, { temp: 'c' })).outside, '-4.5');
          { const FS = require(path.join(A, 'find_signals')); assert.deepStrictEqual(FS.find('{"de.bmw.body.Seats":{"fields":[{"name":"statusBeltBuckle"},{"name":"speed"}]},"de.bmw.chassis.X":{"name":"y"},"de.bmw.a.SeatOccupancy":{}}'), ['body.Seats: statusBeltBuckle', 'a.SeatOccupancy']); } H.statusRangeTankStatus({ range: 156, fluidLevelFuelTank: 255 }); assert.strictEqual(c.now(u2).fuel, null); }
        const src = fs.readFileSync(path.join(A, 'data.js'), 'utf8') + fs.readFileSync(path.join(A, 'main.js'), 'utf8');
        assert.ok(!/signals\.(set|call|proxy)|setValue\(|callMethod/.test(src), 'nothing is ever sent to the car');
        const app = JSON.parse(fs.readFileSync(path.join(A, 'app.json')));
        Object.keys(app.signals).forEach((i) => Object.keys(app.signals[i]).forEach((f) => { if (f[0] !== '_') assert.ok(/^[rs]+$/.test(app.signals[i][f]), i + '.' + f + ': read only'); }));
    }
    console.log('ok   the car: speed, g, gear, modes, units, BC button; only listens');

    // the belts: only words without doubt, for a seat its name says; both sides of the car
    {
        const B = (a, b) => ({ statusBeltContactDRD: a, statusBeltContactPSD: b, statusBeltContactDRDR: 'GURT_NICHT_GESTECKT', statusBeltContactPSDR: 'SIGNAL_UNGUELTIG' }), O = { statusSeatOccupancyPSD: 'SITZ_BELEGT', statusSeatOccupancyDRDR: 'SITZ_NICHT_BELEGT' };
        assert.deepStrictEqual(D.beltsOf(B('GURT_GESTECKT', 'GURT_NICHT_GESTECKT'), O, false), [1, 2, 0, -1]); assert.deepStrictEqual(D.beltsOf(B('OPEN', 'CLOSED'), null, false), [2, 1, -1, -1]);
        assert.deepStrictEqual(D.beltsOf({ frontLeft: 'CLOSED', frontRight: 'OPEN', rearLeft: 'CLOSED', rearCenter: 'OPEN' }, null, false), [2, 1, -1, 1]); assert.deepStrictEqual(D.beltsOf({ frontLeft: 'CLOSED' }, null, true), [1, -1, -1, -1]); assert.deepStrictEqual(D.beltsOf({ driver: { state: 'x' }, beltDriver: 'BUCKLED', beltPassengerRear: 'UNBUCKLED' }, null, false), [1, -1, -1, -1]);
        [null, undefined, {}, { statusBeltContactDRD: 1 }, { foo: 'CLOSED' }, { statusBeltContactDRD: 'UNBEFUELLT' }].forEach((v) => assert.strictEqual(D.beltsOf(v, null, false), null, 'no guess: ' + JSON.stringify(v)));
        const c = new D.CarData({}), u = { speed: 'kmh', temp: 'c', power: 'ps' }; c.beltsRaw = B('GURT_GESTECKT', 'GURT_NICHT_GESTECKT'); c.seatsRaw = O; assert.deepStrictEqual([c.now(u).belts, c.now(Object.assign({ lhd: true }, u)).belts], [[1, 2, 0, -1], [2, 1, -1, 0]]);
    }
    // the tyres: pressure in the unit its range tells, temperature, low against the car's own target; not said: nothing made up
    { const c = new D.CarData({}), H = {}, u = { speed: 'kmh', temp: 'c', power: 'ps' }; c.start({ signals: { watch: async (i, n, h) => { Object.assign(H, h); return {}; } } }); assert.deepStrictEqual([c.now(u).tyres[0], c.now(u).tyreUnit], [[null, '', false, 0], '']);
        const all = (n, l) => ['FL', 'FR', 'RL', 'RR'].reduce((o, k, i) => { o[n + k + 'H'] = l[i]; return o; }, {}); H.statusTyrePressure(all('actualValuePressureTyre', [24, 25, 19, 65535])); H.statusTargetTyrePressure(all('targetPressureTyre', [24, 24, 24, 24])); H.statusTyreTemperature(all('actualValueTemperatureTyre', [74, 75, 73, 255]));
        assert.deepStrictEqual([c.now(u).tyres, c.now(u).tyreUnit], [[['2.4', '34\u00b0', false, 1], ['2.5', '35\u00b0', false, 1], ['1.9', '33\u00b0', true, 3], [null, '', false, 0]], 'bar']); }
    { const c = new D.CarData({}), H = {}, u = { speed: 'kmh', temp: 'c', power: 'ps' }; c.start({ signals: { watch: async (i, n, h) => { Object.assign(H, h); return {}; } } }); assert.strictEqual(c.now(u).tyreC, null, 'no tyre said: none shown'); H.statusTyreTemperature({ actualValueTemperatureTyreFLH: 70, actualValueTemperatureTyreFRH: 72, actualValueTemperatureTyreRLH: 255 }); assert.strictEqual(c.now(u).tyreC, 31, 'their middle, without the one not known'); c.carUnits.temp = 'f'; H.statusTyreTemperature({ actualValueTemperatureTyreFLH: 126, actualValueTemperatureTyreFRH: 126, actualValueTemperatureTyreRLH: 255 }); assert.strictEqual(c.now(u).tyreC, 30); }
    /* ---------- when it is ours ---------- */
    {
        const s = M.clean(() => undefined), base = { s: s, agreed: true, locked: false, fresh: true, moving: false, stillMs: 0, gear: 'P', mode: 'comfort' };
        const is = (o, so) => { const r = M.decide(Object.assign({}, base, o, { s: Object.assign({}, s, so) })); return [r.show, r.now, r.why]; };
        assert.deepStrictEqual([s.on, s.hud, s.theme, s.racer_motion], [false, false, 'msport', true], 'nothing until it is put on');
        assert.deepStrictEqual([M.clean((k) => ({ on: true })[k]).hud, M.clean((k) => ({ on: true, hud: false })[k]).hud], [true, false], 'the HUD goes with START until chosen apart');
        assert.deepStrictEqual(is({}), [false, false, 'Off']); s.on = s.hud = true;
        assert.deepStrictEqual(is({}), [true, false, '']);
        // parked and driving, in every gear, at any speed, whatever the driving mode, read or not
        ['P', 'R', 'N', 'D', 'D3', 'S4', 'M2', ''].forEach((g) => [false, true].forEach((m) => ['comfort', 'sport', 'eco', null].forEach((q) => assert.strictEqual(is({ moving: m, gear: g, mode: q })[0], true, g + ' ' + m))));
        assert.strictEqual(is({ known: false })[0], true, 'nothing waits for the driving mode');
        assert.deepStrictEqual(is({ first: true }), [false, false, 'Reading the car'], 'the start animation is due: the gear first'); assert.deepStrictEqual(is({ off: true }), [false, false, 'BMW\'s cluster is closed']); assert.strictEqual(is({ off: true }, { on: false })[2], 'Off');
        assert.deepStrictEqual(is({ locked: true }), [false, true, 'Locked by BCS'], 'at once'); assert.deepStrictEqual(is({ locked: 'License expired' }), [false, true, 'License expired']);
        assert.deepStrictEqual(is({ fresh: false }).slice(0, 2), [false, true], 'no speed: BMW\'s own at once');
        assert.deepStrictEqual(is({ agreed: false }).slice(0, 2), [false, true]);
        // up to 1.29.0 a theme for each driving mode: COMFORT's goes on
        { const c = (o) => M.clean((k) => o[k]).theme;
          assert.deepStrictEqual([c({ theme_comfort: 'mroad', theme_sport: 'anya', theme_eco: 'bmw' }), c({ theme_comfort: 'bmw', theme_sport: 'anya' }), c({ theme_comfort: 'mroad', theme: 'id7_m' }), c({ theme_sport: 'rings' }), c({ theme: 'bmw' }), c({ theme_sport: 'overdrive' }), c({ theme: 'bcs_girl' })], ['mroad', 'anya', 'id7_m', 'msport', 'msport', 'msport', 'msport']); }
        const hud = (o, so) => { const q = M.decideHud(Object.assign({}, base, o, { s: Object.assign({}, s, so) })); return [q.show, q.why]; };
        assert.deepStrictEqual(hud({}), [true, '']);
        assert.deepStrictEqual(hud({}, { on: false }), [false, 'Off'], 'STOP: the HUD goes with the cluster');
        assert.deepStrictEqual(is({}, { hud: false }), [true, false, ''], 'the HUD off, the cluster stays');
        assert.deepStrictEqual(hud({}, { hud: false }), [false, 'Off']);
        assert.strictEqual(hud({ nav: true })[0], false, 'an older BCS NAV\'s big card');
        assert.deepStrictEqual(hud({ moving: true, gear: 'D2' }), [true, '']);
        assert.deepStrictEqual(hud({ locked: true })[0], false); assert.deepStrictEqual(hud({ fresh: false })[0], false);
        assert.deepStrictEqual([M.clean((k) => ({ hud_size: 73, hud_y: -200 })[k]).hud_size, M.clean((k) => ({ hud_size: 73, hud_y: -200 })[k]).hud_y, M.clean((k) => ({ hud_y: -28 })[k]).hud_y], [70, 0, -30]);
        assert.deepStrictEqual([M.clean(() => undefined).bottom, M.clean((k) => ({ bottom: 661 })[k]).bottom, M.clean((k) => ({ bottom: 9 })[k]).bottom, M.bottomStep(684, 1)], [652, 660, 652, 684]);
        assert.strictEqual(M.clean((k) => ({ redline: 7130 })[k]).redline, 7250);
        // every theme drives; a parked one (none now; the way is kept): standing in P only, anything not certain: BMW's own this instant
        assert.deepStrictEqual(T.ORDER.filter((q) => T.THEMES[q].parked), []); assert.deepStrictEqual(T.ORDER, ['msport', 'mroad', 'black_unit_01', 'pocket_racer', 'anya', 'id7_m']);
        T.ORDER.forEach((q) => { const o = { theme: q }; [{ moving: true, gear: 'D3' }, { moving: true, gear: 'R' }, { still: true, gear: 'N' }, { still: true }].forEach((c) => assert.deepStrictEqual(is(c, o), [true, false, ''], q + ' drives')); assert.deepStrictEqual(is({ moving: true, gear: 'D3', fresh: false }, o).slice(0, 2), [false, true], q + ': no speed, BMW\'s own at once'); assert.deepStrictEqual(hud({ moving: true, gear: 'D3' }, o), [true, '']); });
        { const R = { theme: 'mroad' }, OK = { still: true }; T.THEMES.mroad.parked = true;
          assert.deepStrictEqual(is(OK, R), [true, false, '']); assert.deepStrictEqual(hud(OK, R), [true, '']);
          [{ still: undefined }, { still: false }, { still: true, moving: true }, { still: true, gear: '' }, { still: true, gear: 'R' }, { still: true, gear: 'D' }, { still: true, fresh: false }, { still: true, locked: true }].forEach((o) => assert.deepStrictEqual(is(o, R).slice(0, 2), [false, true], JSON.stringify(o)));
          assert.strictEqual(hud({ still: false }, R)[0], false, 'its HUD goes with it'); delete T.THEMES.mroad.parked; }
        { const c = new D.CarData({}), u = { speed: 'mph', temp: 'auto', power: 'ps' }; assert.strictEqual(c.now(u).still, false, 'no speed yet: not known to stand'); c.speed(0); assert.strictEqual(c.now(u).still, true); assert.strictEqual(c.now(u, Date.now() + 7000).still, false, 'stale'); c.speed(64); assert.strictEqual(c.now(u).still, false, '1 km/h is rolling'); c.speed(6400); assert.ok(Math.abs(c.now(u).speedNow - 104 / 1.609344) < 0.01); }
    }
    /* ---------- the license ---------- */
    {
        const { License, monthsOn, text } = require(path.join(A, 'license')), dir = (n) => { const d = S('lic' + n); fs.mkdirSync(d); return d; }, U = Date.UTC; let now = U(2026, 11, 26, 13);
        assert.deepStrictEqual([monthsOn(U(2026, 11, 26, 13), 6), monthsOn(U(2027, 7, 31), 6)], [U(2027, 5, 26), U(2028, 1, 29)]);
        const d = dir(1), mk = (q) => new License({ dir: q || d, clock: () => now }), a = mk(); assert.strictEqual(a.ok(), true); a.tick(); assert.deepStrictEqual([a.until(), a.left(), a.due(), a.s.by], ['26 Jun 2027', 182, null, 'car']);
        now = U(2027, 5, 22, 23); assert.strictEqual(a.due(), null); now = U(2027, 5, 23, 1); assert.strictEqual(a.due(), 3); now = U(2027, 5, 26, 23); assert.deepStrictEqual([a.ok(), a.due()], [true, 0]); now = U(2027, 5, 27, 0, 1); assert.deepStrictEqual([a.ok(), a.due(), a.why()], [false, null, 'License expired']);
        { const b = mk(); b.tick(); assert.strictEqual(b.until(), '26 Jun 2027', 'a restart begins nothing anew'); }
        // BCS's word
        const st = (id, o) => ({ type: 'state', sources: [Object.assign({ id: 'f', type: 'https', label: FEED_BASE + '?id=3fa9c21b-1111-4000-8000-000000000000&v=3.6.1&hmi=ID7&cl=1.30.0&vin=WBASAMPLE00E12345', status: 'ok' }, o)], components: id ? [{ id: id, source: 'f' }] : [] });
        a.hear(st('bcs-lic-cluster-on-20271226', { status: 'checking' })); assert.strictEqual(a.ok(), false, 'not read yet'); a.hear(st('')); assert.strictEqual(a.ok(), false); a.hear({ sources: st().sources, components: [{ id: 'bcs-lic-cluster-on-20271226', source: 'other' }] }); assert.strictEqual(a.ok(), false, 'another source says nothing');
        a.hear(st('bcs-lic-cluster-on-20271226')); assert.deepStrictEqual([a.ok(), a.until(), a.code, a.vin.slice(-6)], [true, '26 Dec 2027', '3FA9C21B', 'E12345']); a.hear(st('')); assert.strictEqual(a.until(), '26 Dec 2027', 'kept'); a.hear(st('bcs-lic-cluster-off-20271226')); assert.deepStrictEqual([a.ok(), a.why(), mk().ok()], [false, 'Turned off by BCS', false]); a.hear(st('bcs-lic-cluster-on-20271226')); assert.strictEqual(mk().ok(), true);
        // a clock without sense begins and ends nothing; set back, the latest day seen counts
        { const c = dir(2); now = U(1970, 0, 1); const b = mk(c); b.tick(); assert.deepStrictEqual([b.ok(), b.until()], [true, '']); now = U(2027, 0, 1); b.tick(); b.s.seen = U(2027, 6, 5); now = U(2027, 0, 2); assert.strictEqual(b.ok(), false); assert.strictEqual(text(b.s.end), '1 Jul 2027'); }
        console.log('ok   the license: six months, three days\' notice, the last day counts, BCS\'s word before all, a clock set wrong');
    }
    /* ---------- waking: shown before the speed is read, only where the car is certain to stand parked ---------- */
    {
        const W8 = require(path.join(A, 'welcome')), s = Object.assign(M.clean(() => undefined), { on: true }), sure = { sinceWake: 900, sinceUp: 900, said: false, slow: true, gear: 'P', rpm: null };
        const wel = (o, so) => M.welcome(Object.assign({}, s, so), Object.assign({}, sure, o));
        assert.strictEqual(wel({}), true); assert.strictEqual(wel({ rpm: 0 }), true);
        [{ sinceWake: Infinity }, { sinceWake: M.WELCOME_MS }, { slow: false }, { slow: null }, { slow: undefined }, { gear: '' }, { gear: undefined }, { gear: 'R' }, { gear: 'N' }, { gear: 'D' }, { gear: 'D1' }, { rpm: 700 }].forEach((o) => assert.strictEqual(wel(o), false, 'not certain: ' + JSON.stringify(o)));
        // 1.13.0: the head unit was off, not asleep: the car itself says P; the speed never read, or read as 0
        const cold = { sinceWake: Infinity, sinceUp: 1500, said: true, slow: null };
        assert.strictEqual(wel(cold), true); assert.strictEqual(wel(Object.assign({}, cold, { slow: true })), true);
        [{ said: false }, { slow: false }, { gear: 'D' }, { gear: '' }, { rpm: 700 }, { sinceUp: M.WELCOME_MS }].forEach((o) => assert.strictEqual(wel(Object.assign({}, cold, o)), false, JSON.stringify(o)));
        assert.strictEqual(wel({}, { welcome: false }), false, 'switched off');
        const mr = { theme: 'mroad' }, dec = (o, so) => { const r = M.decide(Object.assign({ s: Object.assign({}, s, so), agreed: true, locked: false, fresh: false, known: true, moving: false, still: false, stillMs: 0, gear: 'P', mode: null, welcome: true }, o)); return [r.show, r.now]; };
        [{}, mr].forEach((so) => { assert.deepStrictEqual(dec({}, so), [true, false]); assert.deepStrictEqual(dec({ welcome: false }, so), [false, true], 'no longer certain: at once'); assert.strictEqual(dec({}, Object.assign({ on: false }, so))[0], false, 'STOP comes first'); assert.strictEqual(dec({ locked: true }, so)[0], false); assert.strictEqual(dec({ agreed: false }, so)[0], false); });
        assert.deepStrictEqual(dec({ fresh: true, still: false }, mr), [true, false], 'M ROAD drives');
        // the clock that goes on through a sleep; the last speed read, not the first tick without one
        const up = os.uptime; let T0 = 5000; os.uptime = () => T0;
        try {
            const w = new W8.Wake(); assert.strictEqual(w.since(), Infinity); assert.strictEqual(w.speed(), false, 'the first speed is no return'); T0 += 1; assert.strictEqual(w.tick(), 0); T0 += 59; assert.strictEqual(w.tick(), 0); assert.strictEqual(w.since(), Infinity);
            T0 += 600; assert.strictEqual(w.tick(), 600000); assert.ok(w.since() < 100); assert.strictEqual(w.tick(), 0, 'once'); T0 += 5; assert.strictEqual(w.speed(), false, 'the wake has said so already');
            assert.strictEqual(w.whole, true, 'the head unit slept'); { const h = process.hrtime; let r = 1e6; process.hrtime = () => [r, 0]; try { const z = new W8.Wake(); r += 600; T0 += 600; assert.ok(z.tick() && !z.whole, 'only this app was frozen: no proof of a parked car'); } finally { process.hrtime = h; } } w.last = w.heard = T0 * 1000;
            T0 += 30; w.tick(); T0 += 40; w.tick(); assert.strictEqual(w.speed(), true, 'awake, the speed not read for over a minute'); assert.strictEqual(w.speed(), false);
        } finally { os.uptime = up; }
        // the car sets the clock back: a speed from then is not taken for a fresh one
        { const c = new D.CarData({}), u = { speed: 'kmh', temp: 'c', power: 'kw' }, n = Date.now(); c.speed(0); assert.ok(c.now(u, n).fresh); assert.strictEqual(c.now(u, n - 3600000).fresh, false); assert.strictEqual(c.now(u, n - 3600000).slow, true); }
        { const p = new W8.Presses(); let hit = 0; for (let i = 0; i < W8.STOP_PRESSES; i++) hit += p.press(); assert.strictEqual(hit, 1); assert.ok(W8.STOP_PRESSES > M.pagesFor(s).length, 'a round of the pages is not a stop'); const q = new W8.Presses(), h = process.hrtime; let t = 100; process.hrtime = () => [t, 0]; try { let any = false; for (let i = 0; i < 30; i++) { t += 0.7; any = q.press() || any; } assert.ok(!any, 'pressed calmly: never'); } finally { process.hrtime = h; } }
        { const F = S('power.json'), p = new W8.Power(F, { info() {}, warn() {} }); ['STANDBY', 'FULL_ON_USER_ON', 'car=FAHREN', 'FULL_ON_USER_ON', 'car=WOHNEN'].forEach((v) => p.hear(v, '12-25 07:15:02', 'P')); assert.strictEqual(p.list.length, 4, 'every new word once'); const q = new W8.Power(F, { info() {}, warn() {} }); assert.ok(/STANDBY [(]P[)],.*FULL_ON_USER_ON.*car=FAHREN.*car=WOHNEN/.test(q.line())); }
        // BMW's cluster starts up and shuts down with the car's own state
        assert.deepStrictEqual([{ statusConditionVehicle: 'FAHRBEREITSCHAFT_BEENDEN' }, { statusConditionVehicle: 10 }, { statusConditionVehicle: 15 }, { controlBasePartialNetworks: 1 }, null].map(W8.conditionOf), [12, 10, null, null, null]);
        assert.deepStrictEqual([[null, 10], [10, 12], [12, 5], [12, 7], [7, 5], [5, 2], [2, 5], [5, 7], [7, 8], [5, 8], [8, 10], [12, 8], [10, 5], [10, 2], [12, 10]].map((q) => W8.kombi(q[0], q[1])), ['', 'close', '', '', 'close', '', 'enter', 'open', 'open', 'open', '', 'open', 'close', 'close', 'open']);
        // the log: kept over a restart, a broken file is none, big values cut
        { const F = S('wakes.json'), L = { info() {}, warn() {} }; let d = new W8.Diary(F, L); d.begin('one'); d.note('speed', { v: 0 }); d.note('speed', { v: 1 }); d.note('gear', 'P', true); d.note('gear', 'P', true); d.note('gear', 'D', true); d.note('x', { a: 'y'.repeat(900), b: 1 }); d.begin('two'); d = new W8.Diary(F, L); const l = d.lines(); assert.strictEqual(l.length, 1); assert.ok(/^one: .*speed 0, .*gear P, .*gear D, .*x a:y+$/.test(l[0]) && l[0].length < 200, l[0]); fs.writeFileSync(F, '{"x'); assert.deepStrictEqual(new W8.Diary(F, L).lines(), []); fs.writeFileSync(F, '[1,{"head":2}]'); assert.deepStrictEqual(new W8.Diary(F, L).lines(), []); }
        { const FS = require(path.join(A, 'find_signals')); assert.deepStrictEqual(FS.find('{"de.bmw.body.Doors":{"fields":[{"name":"statusDoorOpen"},{"name":"statusCentralLocking"},{"name":"color"}]},"de.bmw.a.B":{"n":"statusTerminal15"}}', FS.WAKE), ['body.Doors: statusDoorOpen, statusCentralLocking', 'a.B: statusTerminal15']); }
    }
    console.log('ok   waking: before the speed is read only when certainly parked, STOP first, the clock set back, the wake log');
    assert.deepStrictEqual(mapPart({ w: 628, h: 412 }, 'map:1088x480'), { src_x: 180, src_y: 0, src_w: 728, src_h: 480 });
    assert.ok(fonts().text.measure(fit(fonts().text, 'A very long title '.repeat(8), 44, 500), 44).width <= 500);
    assert.strictEqual(clock(3725), '1:02:05');
    {
        const f = fonts().msnum, g = layOut(f, '128', 336, 146, 'right', 4), w = f.measure('128', 146).width, at = (i) => [Math.floor(g[i * 4 + 2] / 256), g[i * 4 + 2] % 256, Math.floor(g[i * 4 + 3] / 256), g[i * 4 + 3] % 256];
        ['1', '2', '8'].forEach((c, i) => { const q = f.glyphs.get(c.charCodeAt(0)); assert.deepStrictEqual(at(i), [q.x, q.w, q.y, q.h], 'the glyph of ' + c); });
        assert.deepStrictEqual(g.slice(12), [0, 0, 0, 0]);
        assert.ok(g[0] >= 336 - w - 20 && g[0] < g[4] && g[4] < g[8]);
        assert.strictEqual(layOut(f, '12345', 336, 146, 'left', 4).length, 16, 'never more than the shader holds');
        Object.keys(fonts()).forEach((k) => fonts()[k].glyphs.forEach((q) => assert.ok(q.w < 256 && q.h < 256)));
    }
    {
        const { Lock } = require(path.join(A, 'bcs_lock')), l = new Lock({ dir: dir });
        assert.ok(l.wanted(), 'closed until BCS answers'); l.set(true, ''); assert.ok(!new Lock({ dir: dir }).wanted(), 'open is kept (Node 8 too)'); l.set(false, 'locked'); assert.ok(l.wanted() && new Lock({ dir: dir }).wanted(), 'the lock is kept');
        l.set(true, ''); assert.ok(!l.wanted());
    }
    // the themes, each with its name, picture and HUD
    {
        const P = require(path.join(A, 'previews'));
        assert.deepStrictEqual([Object.keys(T.THEMES), Object.keys(HD.D), Object.keys(P.cluster), Object.keys(P.hud)], new Array(4).fill(['msport', 'mroad', 'black_unit_01', 'pocket_racer', 'anya', 'id7_m'])); assert.deepStrictEqual(ALL.slice().sort(), Object.keys(T.THEMES).sort()); T.HELD.forEach((q) => { assert.ok(T.ORDER.indexOf(q) < 0); assert.strictEqual(M.clean((k) => ({ theme_sport: q })[k]).theme_sport, 'msport', q + ': not approved, not to be chosen'); });
        ['cluster', 'hud'].forEach((k) => ALL.forEach((q) => { const im = P.unpack(P[k][q]); assert.ok(im && im.rgba.length === im.w * im.h * 4, k + '\'s picture of ' + q); }));
        // every HUD between the windscreen's top edge and the line over BMW's speed, at every setting
        const near = (x, y) => Math.abs(x - y) < 1e-6, B = HD.D.msport.area;
        const a = fitHud('hud:800x480', 100, 0, 34), b = fitHud('map:1088x480,hud:480x240', 100, 0, 34);
        assert.ok(near(a.k, 1) && near(a.y(300), 300) && near(a.x(400), 400) && near(b.k, 0.5) && near(b.y(300), 150) && near(b.x(400), 240));
        assert.ok(near(fitHud('hud:800x480', 100, 0, 140, B).k, 1), 'APEX in its full size at the standard top edge');
        ['hud:800x480', 'hud:480x240'].forEach((h) => [HD.AREA, B].forEach((r) => { for (let top = 40; top <= 220; top += 10) for (let z = 60; z <= 100; z += 10) for (let mv = -100; mv <= 0; mv += 10) {
            const q = fitHud(h, z, mv, top, r), s = h === 'hud:800x480' ? 1 : 0.5;
            assert.ok(q.y(r.y) >= top * s - 1e-6 && q.y(r.y + r.h) <= 326 * s + 1e-6, h + ' top ' + top + ' size ' + z + ' move ' + mv);
        } }));
        const m = HD.D.msport; ['gear', 'rev', 'oil', 'cool'].forEach((n) => assert.ok(m[n][1] + m[n][2] * 0.37 <= 326 && m[n][1] - m[n][2] * 0.37 >= 140, 'APEX ' + n));
        const top = (v) => M.clean((k) => ({ hud_top: v })[k]).hud_top; assert.deepStrictEqual([undefined, 160, 163, 20, 999].map(top), [140, 160, 160, 140, 140]);
    }
    // BCS NAV on the HUD: its map or a turn
    {
        const { HudFeed: F } = (() => { process.env.BCS_NAV_MAP_DIR = S('hudnav'); fs.mkdirSync(S('hudnav')); Object.keys(require.cache).forEach((k) => { if (/bcs_cluster_theme.feeds/.test(k)) delete require.cache[k]; }); return require(path.join(A, 'feeds')); })();
        const h = new F(), poll = () => new Promise((r) => h.poll(r)), put = (n, j) => fs.writeFileSync(S('hudnav/' + n), JSON.stringify(j));
        assert.strictEqual(!!(await poll()), false, 'no BCS NAV');
        put('status.json', { state: 'showing', hud: 0, hud_state: 'off' }); assert.strictEqual(!!(await poll()), false, 'its map on the cluster only');
        put('status.json', { state: 'showing', hud: 1, hud_state: 'showing' }); assert.strictEqual(await poll(), true, 'its map on the HUD');
        put('status.json', { state: 'showing', hud: 0, hud_state: 'off' }); put('card.json', { kind: 'left' }); assert.strictEqual(await poll(), true, 'a turn');
        await sleep(20); put('card.json', { kind: 'none' }); assert.strictEqual(!!(await poll()), false, 'the route over');
    }
    console.log('ok   the theme, its HUD inside the strip the windscreen shows, BCS NAV first on the HUD');
    console.log('ok   when it shows: START, driving, parked, modes, the car known first, lock, stale speed');

    /* ---------- the scene ---------- */
    const make = (sock, o) => new ClusterScene(Object.assign({ theme: 'msport', pages: ['nav', 'media', 'g'], page: 'nav', redline: 7000, shift: 6700, socket: sock, log: QUIET }, o));
    {
        const held = {}, f = await fake.start(S('a'), { showMs: 300, never: (l) => held.on && l.kind === 'effect' && l.z === 42 }), s = make(S('a'));
        held.on = true;
        let said = 0; s.log = { info() {}, warn() { said++; } };
        s.update(VAL, MEDIA, NAV);
        await until(() => s.state === 'ready', 4000, 'loaded, not asked for');
        assert.ok(!f.log.some((e) => e.m && e.m.visible === 1 && e.m.op === 'set'), 'loaded ahead: nothing on');
        assert.ok(f.ops('layer').some((l) => l.preload === 1) || f.ops('set').some((l) => l.preload === 1), 'the cluster loads it ahead');
        s.show(true);
        await until(() => f.panel === 'shown', 2000, 'the panel');
        await sleep(400);
        assert.strictEqual(s.state, 'arming', 'a layer not ready: the animation waits');
        assert.strictEqual(f.ops('animate').length, 0, 'nothing plays yet: BMW\'s cluster is still what is seen');
        await until(() => s.state === 'intro', 6000, 'and goes on without it after a while');
        assert.ok(said === 1, 'said so');
        s.close(); f.close();
    }
    {
        const f = await fake.start(S('b')), s = make(S('b'));
        s.update(VAL, MEDIA, NAV); s.show(true);
        await until(() => s.state === 'intro', 4000, 'intro');
        const rev = s.V.rev.ref, live = s.V.live.ref;
        await sleep(330);
        // nothing but the dead man's hold is left to the cluster's own clock (glide.js)
        assert.ok(f.ops('animate').length && f.ops('animate').every((m) => m.ref === live), 'only the dead man\'s is an animation');
        assert.ok(!f.ops('host').length, 'the map stays where it was until its place is covered');
        await until(() => s.state === 'shown', 5000, 'shown'); assert.ok(!f.ops('host').length, 'nor while the gauges open: its first pictures would take time from them');
        await sleep(120);
        const seen = (ref) => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === ref).map((e) => [e.t, Number(e.m.v)]), up = seen(rev).filter((q) => q[0] > 100), sweep = seen(s.V.rpm.ref).map((q) => q[1]);
        assert.ok(up.length > 25 && up.every((q, i) => !i || q[1] >= up[i - 1][1]) && up.slice(-1)[0][1] === 1, 'it opens evenly, in ' + up.length + ' steps');
        assert.ok(Math.max.apply(null, up.map((q, i) => i ? q[1] - up[i - 1][1] : 0)) < 0.15, 'without a jump');
        assert.ok(Math.max.apply(null, sweep) > 0.998 && Math.abs(sweep.slice(-1)[0] - 750 / s.max) < 0.001, 'parked: the rev counter sweeps, then stands where the engine is');
        assert.ok(f.ops('host').some((h) => h.target === 'map' && h.w === s.left.w), 'the map in our left side');
        // the dead man's hold: started again in time, for every number
        const t0 = f.now();
        await sleep(3300);
        const t1 = f.now();
        const p = f.log.filter((e) => e.t >= t0 && e.m && e.m.op === 'animate');
        assert.ok(p.filter((e) => e.m.ref === live).length >= 2 && p.every((e) => e.m.ref !== live || e.m.keys.indexOf(HOLD_MS + ':1') > 0));
        assert.ok(Object.keys(s.L).every((k) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === 'u_live')), 'stuck: everything goes, the speed too');
        // driving: the speed and the revs change all the time, and no number ever depends on an animation
        {
            const at = f.now();
            for (let i = 0; i < 60; i++) { s.speed(40 + i); s.rpm(1500 + i * 60); await sleep(20); }
            await sleep(30);
            const q = f.log.filter((e) => e.t >= at && e.m).map((e) => e.m), vals = Object.keys(s.V).map((k) => s.V[k].ref);
            assert.strictEqual(q.filter((m) => m.op === 'uniform' && m.ref === s.L.speed.ref && m.name === 'u_g').length, 60, 'every speed, once, whole');
            assert.ok(q.filter((m) => m.op === 'animate').every((m) => m.ref === live), 'no animation of a number');
            { const n = q.filter((m) => m.op === 'value' && m.ref === s.V.rpm.ref).map((m) => Number(m.v)); assert.ok(n.length > 40 && n.every((v, i) => !i || v >= n[i - 1] - 0.002), 'the revs glide between two readings: ' + n.length); assert.ok(vals.length); }
            assert.ok(!q.some((m) => m.op === 'set' || m.op === 'drop' || (m.op === 'uniform' && /color|u_at|page/.test(m.name))), 'nothing hides it');
            assert.ok(!f.ops('layer').some((l) => l.kind === 'text'));
        }
        // idle: what it costs the link
        const bytes = f.log.filter((e) => e.t >= t0 && e.t < t1).reduce((a, e) => a + (e.m ? JSON.stringify(e.m).length : e.px.length), 0) / 3.3;
        assert.ok(bytes < 4096, 'idle: ' + Math.round(bytes) + ' bytes a second');
        // the BC button
        assert.ok(s.next()); assert.ok(s.next());
        await sleep(500);
        assert.strictEqual(s.page, 'g', 'two quick presses: two pages on');
        assert.strictEqual(f.ops('host').slice(-1)[0].shown, 0, 'the map nowhere while the G-force shows');
        s.next(); await sleep(500); assert.strictEqual(s.page, 'nav');
        // the shift point
        s.rpm(6800); await sleep(30);
        assert.strictEqual(f.ops('uniform').filter((u) => u.name === 'u_shift').slice(-1)[0].v, '1');
        // the speed lost: off this instant
        s.show(false, true);
        assert.strictEqual(s.state, 'ready');
        await sleep(50);
        assert.ok(Array.from(f.layers.values()).every((l) => l.canvas || !l.visible), 'all hidden');
        assert.strictEqual(f.ops('unhost').length, 1, 'the map goes back');
        // the start animation once more, from the app: the panel stays ours, nothing is made or loaded again
        s.show(true);
        await until(() => s.state === 'shown', 9000, 'again');
        { const n = f.ops('layer').length, t2 = Date.now(); assert.ok(s.replay()); await until(() => s.state === 'intro', 1500, 'replayed'); assert.ok(Date.now() - t2 < 1200 && f.ops('layer').length === n && f.panel === 'shown'); await until(() => s.state === 'shown', 5000, 'and shown'); }
        s.show(false, true);
        // and again, then the normal way off
        s.show(true);
        await until(() => s.state === 'shown', 9000, 'again');
        s.show(false);
        assert.strictEqual(s.state, 'closing');
        await until(() => s.state === 'ready', 2000, 'closed');
        // the renderer restarts: all again by itself
        s.show(true);
        await until(() => s.state === 'shown', 9000, 'shown');
        f.conns.forEach((c) => c.destroy());
        await until(() => s.state !== 'shown', 2000, 'noticed');
        await until(() => s.state === 'shown', 12000, 'back by itself');
        // turned off in the middle of the start
        s.show(false, true); s.show(true);
        await until(() => s.state === 'intro', 5000, 'starting');
        s.show(false);
        await until(() => s.state === 'ready', 6000, 'and off');
        s.close(); f.close();
        console.log('ok   the scene: loaded before it plays, map, pages, dead man, off at once, renderer restart (idle ' + Math.round(bytes) + ' B/s)');
    }
    {
        const f = await fake.start(S('c'), { hello: { values: 0, canvas: 0 } }), s = make(S('c'));
        s.update(VAL, MEDIA, NAV); s.show(true);
        await until(() => s.state === 'old', 2000, 'an old renderer');
        assert.ok(!f.ops('layer').length, 'nothing drawn on it');
        s.close(); f.close();
    }

    /* ---------- M Sport: after the locked picture ---------- */
    {
        const V0 = Object.assign({}, VAL, { speed: 0, rpm: 750 }), MS = require(path.join(A, 'msport')), src = fs.readFileSync(path.join(A, 'msport.js'), 'utf8'), app = ['main.js', 'data.js', 'model.js', 'scene.js'].map((n) => fs.readFileSync(path.join(A, n), 'utf8')).join('');
        // the picture's sample values and the picture itself are not in the app
        assert.ok(!/['"](2708|17:15|456|[+]?28[.]0|1[.]8)/.test(src + app) && !/factory\s*:\s*[{'"0-9]/.test(app), 'no sample values in the app');
        assert.ok(!fs.readdirSync(A).some((n) => /master|[.](png|jpe?g)$/.test(n) && n !== 'icon.png') && !/data:image|iVBOR/.test(src));
        const f = await fake.start(S('ms')); let s = make(S('ms'), { theme: 'msport', page: 'media' }); const glyph = (k) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === 'u_g').slice(-1)[0].v, uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v;
        const same = (k, t) => { const l = s.L[k]; assert.deepStrictEqual(glyph(k).split(/[ ,]+/).map(Number), layOut(l.font, t, Math.round(l.r[2]), l.size, l.align, l.n, Math.round((l.r[3] - l.size) / 2)), k + ' says ' + t); };
        s.update(Object.assign({}, V0), MEDIA, NAV); s.show(true);
        await until(() => s.state === 'shown', 9000, 'M Sport shown');
        const cv = f.ops('canvas');
        // what it takes of the 16 MB all apps share: 1.6.3's 5.8 MB canvas and picture were refused beside BCS NAV's on the car
        assert.strictEqual(cv.length, 0, 'no canvas');
        { const by = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 1 : 4), 0); assert.ok(by <= 3 * 1048576, 'pictures and fonts: ' + (by / 1048576).toFixed(2) + ' MB'); assert.ok(f.ops('asset').some((m) => m.w === require(path.join(A, 'art_msport')).w && m.format === 'r8')); }
        assert.ok(f.layers.size <= 64 && Array.from(f.layers.values()).every((l) => l.canvas || (l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720)), 'inside the panel');
        assert.ok(Object.keys(s.L).every((k) => ['u_live', 'u_rev'].every((n) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === n))), 'stuck: everything goes');
        assert.ok(f.ops('link').some((m) => m.ref === s.L.tach.ref && m.name === 'u_rpm'), 'the ribbon follows the revs');
        // the ground is closed down to BMW's line of writing, and nothing of ours stands under the hood (Cockpit+'s HOOD), on BMW's lamps or its gear window
        { const g = f.layers.get(s.L.ground.ref); assert.deepStrictEqual([g.x, g.y, g.w, g.h], [0, 0, 1920, 720]); assert.strictEqual(uni('ground', 'u_bottom'), '661'); }
        const clear = (q) => Object.keys(q.L).filter((k) => k !== 'ground').forEach((k) => { const l = f.layers.get(q.L[k].ref), hits = (z) => l.x < z[2] && l.x + l.w > z[0] && l.y < z[3] && l.y + l.h > z[1];
            assert.ok(l.y >= (q.L[k].font ? 64 : 68), k + ' under the hood');      // (writing: its letters stand inside)
            [[505, 648, 762, 720], [1380, 656, 1460, 720]].forEach((z) => assert.ok(!hits(z), k + ' ' + [l.x, l.y, l.w, l.h] + ' on BMW\'s ' + z)); });
        clear(s);
        // few shaders: the renderer lets 16 new ones to the cluster at once, the next one 125 ms later: the G-force page's own, made last (each page alone: below)
        { const l = f.ops('layer').filter((q) => q.fs).map((q) => q.fs), set = new Set(l); assert.ok(set.size <= 17, set.size + ' shaders'); assert.deepStrictEqual(Array.from(set).slice(-2), ['g_meter', 'l_bars'].map((k) => f.layers.get(s.L[k].ref).fs), 'the last ones are the G-force\'s and the bars\''); }
        {   // the trip computer: the car's own values, or "--"
            const s3 = make(S('ms'), { theme: 'msport', page: undefined, pages: M.pagesFor(M.clean(() => undefined), 'msport') }), u3 = (k, n) => f.ops('uniform').filter((m) => m.ref === s3.L[k].ref && m.name === n).slice(-1)[0].v;
            s.close(); s3.update(Object.assign({}, V0, { use: ['9.8', 'L/100 km', 0.49], range: 153, odo: 2708, trip: '42', farUnit: 'km' }), MEDIA, NAV); s3.show(true); await until(() => s3.state === 'shown', 9000, 'the trip page');
            assert.strictEqual(s3.page, 'trip'); assert.deepStrictEqual([s3.said.x_use, s3.said.x_unit, s3.said.b_range, s3.said.x_total + ' ' + s3.said.x_trip, s3.said.head, u3('x_bar', 'u_fill')], ['9.8', 'L/100 km', '', '2708 km 42 km', 'Trip computer', '0.49']);
            assert.ok(f.layers.size <= 64, f.layers.size + ' layers of 64'); s3.update(Object.assign({}, V0, { factory: true, trip: '2708.0', farUnit: 'km' }), MEDIA, NAV); await sleep(30); assert.strictEqual(s3.said.head, 'Values since factory');
            clear(s3);
            // the bottom line: ours only where we have the value; never over BMW's gear window or its belt and airbag lamps
            const line = () => u3('ground', 'u_line').split(/[ ,]+/).join(); assert.strictEqual(line(), '0,1,0', 'no clock, no temperature: BMW\'s own at both sides'); assert.ok(!s3._on('b_clock') && !s3._on('b_temp'));
            s3.update(Object.assign({}, V0, { clock: '17:15', range: 456, outside: '+28.0', farUnit: 'km' }), MEDIA, NAV); await sleep(30); assert.strictEqual(line(), '1,1,1'); assert.deepStrictEqual(['b_clock', 'b_range', 'b_km', 'b_temp', 'b_deg'].map((k) => s3.said[k]), ['17:15', '456', 'km', '+28.0', '\u00b0C']); assert.ok(s3._on('b_pump') && s3._on('b_temp'));
            { const x = () => f.layers.get(s3.L.b_pump.ref).x, was = x(); s3.update(Object.assign({}, V0, { clock: '17:15', range: 1050, outside: '+28.0', farUnit: 'km' }), MEDIA, NAV); await sleep(30); assert.ok(was - x() >= 28, 'the pump makes room'); }
            s3.update(Object.assign({}, V0, { clock: null, range: 456, outside: '+28.0', farUnit: 'km' }), MEDIA, NAV); await sleep(30); assert.strictEqual(line(), '0,1,1'); assert.ok(!s3._on('b_range'));
            { const X = MS.GEAR, near = [[505, 690, 656], [1380, 1460, 656]]; assert.ok(X.x0 <= 1380 && X.x1 >= 1460 && X.y <= 656); ['left', 'mid', 'right'].forEach((k) => near.forEach((q) => assert.ok(MS.LINE[k][1] <= q[0] || MS.LINE[k][0] >= q[1], k + ' clear of BMW\'s ' + q)));
            }
            s3.update(Object.assign({}, V0, { use: null, range: null, odo: null, farUnit: 'km' }), MEDIA, NAV); await sleep(30); assert.deepStrictEqual([s3.said.x_use, s3.said.x_total], ['--', '--']);
            // the turn card and the arrival time over the map
            const px = (h) => Buffer.alloc(360 * h * 4, 255); s3.next(); await sleep(450); assert.strictEqual(s3.page, 'nav');
            s3.update(V0, null, { live: true, msg: '', sub: '', card: px(56), eta: px(30), cardId: 7 }); await sleep(40); assert.ok(s3._on('n_card') && s3._on('n_eta')); s3.update(V0, null, { live: true, msg: '', sub: '', card: null, eta: null, cardId: 8 }); assert.ok(!s3._on('n_card') && !s3._on('n_eta'));
            s3.close(); await sleep(50); s = make(S('ms'), { theme: 'msport', page: 'media' }); s.update(Object.assign({}, V0), MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, 'M Sport again');
        }
        // the baked picture is of the theme as it is now
        { const A2 = require(path.join(A, 'art_msport')); Object.keys(MS.SHEET).forEach((k) => { const q = MS.SHEET[k]; assert.deepStrictEqual(A2.at[k].slice(2), [q.w, q.h], k + ': run tools/msport_bake.py'); assert.ok(A2.at[k][0] + q.w <= A2.w && A2.at[k][1] + q.h <= A2.h); assert.ok(f.ops('uniform').some((m) => m.ref === s.L[k].ref && m.name === 'u_src')); }); assert.strictEqual(Buffer.from(A2.pal, 'base64').length, 2048);
          assert.strictEqual(JSON.parse(cp.execFileSync('node', [path.join(ROOT, 'tools', 'msport_bake.js')], { maxBuffer: 1 << 28 })).ah, A2.h); }
        // the pictures go over before anything is seen, none during the start (it stood still for them on the car)
        { const px = f.log.filter((e) => e.px), on = f.log.filter((e) => e.m && e.m.op === 'set' && e.m.visible === 1); assert.ok(px.length && on.length); }
        // as the mockup: the oil on its gauge, 50 to 150, the fuel; no line of figures under them
        same('gear', 'P'); same('speed', '0'); same('o2', '150'); same('o1', '100'); same('o0', '50'); same('ou', '\u00b0C');
        assert.ok(!s.said.head, 'no title over the album');
        assert.ok(['r_oil', 'r_water', 'r_fuel'].every((k) => !s.L[k]), 'no temperatures written out');
        assert.strictEqual(uni('oil', 'u_fill'), '0.4'); assert.strictEqual(uni('fuel', 'u_fill'), '-1', 'no fuel signal: no level');
        s.update(Object.assign({}, V0, { fuelL: 34, fuel: 0.5 }), MEDIA, NAV); await sleep(40); assert.strictEqual(uni('fuel', 'u_fill'), '0.5');
        s.update(Object.assign({}, V0, { speed: null, gear: '', oil: null, oilC: null, coolant: null, coolantC: null, tempUnit: '\u00b0F' }), MEDIA, NAV); await sleep(40);
        same('speed', '--'); same('gear', '-'); same('o2', '302'); same('o1', '212'); same('o0', '122'); same('ou', '\u00b0F'); assert.strictEqual(uni('oil', 'u_fill'), '-1');
        for (const t of [['8', 'R'], ['88', 'N'], ['288', 'M8'], ['188', 'S3']]) { s.update(Object.assign({}, V0, { speed: t[0], gear: t[1] }), MEDIA, NAV); await sleep(20); ['speed', 'gear'].forEach((k, i) => { const l = s.L[k]; same(k, t[i]); assert.ok(l.font.measure(t[i], l.size).width <= l.r[2] + 1, k + ' ' + t[i] + ' is not cut'); }); }
        s.rpm(6900); await sleep(30); assert.deepStrictEqual([uni('tach', 'u_shift'), uni('plate', 'u_shift')], ['1', '1']); s.rpm(800); await sleep(30); assert.strictEqual(uni('tach', 'u_shift'), '0');
        // the pages; the phone's map behind the left facet; BMW's warning and the lost speed: off, and back
        s.next(); await sleep(450); assert.strictEqual(s.page, 'g'); assert.strictEqual(uni('art', 'u_nav'), '0');
        s.next(); await sleep(450); assert.strictEqual(uni('art', 'u_nav'), '1'); { const h = f.ops('host').slice(-1)[0]; assert.deepStrictEqual([h.x, h.y, h.w, h.h], [52, 147, 1202, 427], 'over the whole blue shape'); const at = 52 + (544 - h.src_x) * 1202 / h.src_w; assert.ok(Math.abs(at - 600) < 1.5, 'the phone\'s arrow clear of P: ' + at); assert.ok(h.src_x + h.src_w <= 1088 && h.src_y + h.src_h <= 480 && Math.abs(1202 / h.src_w * h.src_h / 427 - 1) < 0.01, 'not stretched'); assert.ok(MS.SHAPE.every((q) => q[0] >= 52 && q[0] <= 1254 && q[1] >= 147 && q[1] <= 574)); assert.deepStrictEqual(MS.mapPart('map:1632x720').src_x, 132); }
        s.show(false, true); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => l.canvas || !l.visible), 'all off at once');
        s.show(true); await until(() => s.state === 'shown', 9000, 'and back');
        s.close(); f.close();
        {   // the renderer's memory full at first: made again once there is room (BCS NAV has let go), and complete
            let no = 1; const f4 = await fake.start(S('mf'), { refuse: (m) => no > 0 && m.op === 'asset' && m.w > 1000 && no-- && 'the service\'s pixel memory is full' }), q = make(S('mf'), { theme: 'msport', log: { info() {}, warn() {} } });
            q.update(Object.assign({}, V0), MEDIA, NAV); q.show(true); await until(() => q.state === 'shown', 12000, 'after the memory was full');
            assert.deepStrictEqual(q.status().missing, []); assert.strictEqual(f4.ops('hello').length, 2); q.close(); f4.close();
        }
        for (const red of [5000, 6500, 7000, 8500]) { const f2 = await fake.start(S('mr')), q = make(S('mr'), { theme: 'msport', redline: red, shift: red - 300 }); q.update(Object.assign({}, V0), MEDIA, NAV); await until(() => q.state === 'ready', 5000, 'ready'); assert.strictEqual(Object.keys(q.L).filter((k) => /^n[0-9]+$/.test(k)).length, T.revMax(red) / 1000 + 1); assert.ok(f2.ops('uniform').some((m) => m.name === 'u_red' && Math.abs(Number(m.v) - red / T.revMax(red)) < 0.001), 'the redline as set: ' + red); q.close(); f2.close(); }
        console.log('ok   M Sport: clear of the hood, BMW\'s lamps and gear, the panel closed, what the car does not give is not shown, scale, pages, off at once');
    }
    /* ---------- M Road: after its locked picture ---------- */
    {
        const R = require(path.join(A, 'mroad')), src = fs.readFileSync(path.join(A, 'mroad.js'), 'utf8'), app = fs.readdirSync(A).filter((n) => /[.]js$/.test(n) && !/^(art|fonts|previews|mark|bcs_logo)/.test(n)).map((n) => fs.readFileSync(path.join(A, n), 'utf8')).join('').replace(/\/\*[^]*?\*\//g, '');
        // nothing of the PC's test picture is in the app: no sample values, nothing that is BMW's to say, no picture; and the app never asks for it
        assert.ok(!/text: '(76|80|65|SET|MDM|OFF|SPEED|LIMIT|---)'/.test(app) && !/mroad_fixture|mroad_map|MAPJSON|bench\s*:/.test(app), 'the test picture stays on the PC');
        assert.ok(!/data:image|iVBOR/.test(src) && !fs.readdirSync(A).some((n) => /master|[.](jpe?g|webp)$/.test(n)));
        // where a speed stands: each figure at its own place, even between two, never past the ends
        ['mph', 'kmh'].forEach((u) => { const k = R.LEFT[u], unit = u === 'mph' ? 'mph' : 'km/h'; k.forEach((v, i) => assert.ok(Math.abs(R.speedPart(v, unit) - (R.LEFT.y[0] - R.LEFT.y[i]) / (R.LEFT.y[0] - R.LEFT.y[8])) < 1e-4, unit + ' ' + v)); assert.strictEqual(R.speedPart(400, unit), 1); assert.strictEqual(R.speedPart(null, unit), 0); let was = -1; for (let v = 0; v <= k[8]; v++) { const x = R.speedPart(v, unit); assert.ok(x > was); was = x; } });
        const f = await fake.start(S('rd')), s = make(S('rd'), { theme: 'mroad', page: 'nav', pages: ['trip', 'nav', 'media', 'g'], sign: true }), uni = (q, k, n) => f.ops('uniform').filter((m) => m.ref === q.L[k].ref && m.name === n).slice(-1)[0].v, V0 = Object.assign({}, VAL, { speed: 0, speedNow: 0, rpm: 750 });
        s.update(V0, MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, 'M Road shown'); await sleep(140);
        { const by = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 1 : 4), 0); assert.strictEqual(f.ops('canvas').length, 0); assert.ok(by <= 3.2 * 1048576, 'pictures and fonts: ' + (by / 1048576).toFixed(2) + ' MB'); assert.ok(f.layers.size <= 72, f.layers.size + ' layers'); }
        assert.ok(Object.keys(s.L).every((k) => ['u_live', 'u_rev'].every((n) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === n))), 'stuck: everything goes');
        ['trip', 'nav', 'media', 'g'].forEach((pg) => { const set = new Set(Object.keys(s.L).filter((k) => !s.L[k].page || s.L[k].page.split(' ').indexOf(pg) >= 0).map((k) => f.layers.get(s.L[k].ref).fs)); assert.ok(set.size <= require(path.join(A, 'scene')).FIRST, pg + ': ' + set.size + ' shaders'); });
        // BMW's belt and airbag lamps and its gear window: nothing of ours on them; the ground opens for its speed limit sign, and the map ends above it
        const clear = () => Object.keys(s.L).filter((k) => k !== 'ground').forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720, k + ' inside'); [[505, 648, 762, 720], [R.GEAR.x0, R.GEAR.y, R.GEAR.x1, 720]].forEach((z) => assert.ok(!(l.x < z[2] && l.x + l.w > z[0] && l.y < z[3] && l.y + l.h > z[1]), k + ' ' + [l.x, l.y, l.w, l.h] + ' on BMW\'s ' + z)); });
        // the owner's photo of 2026-12-25: under the hood (its edge as tools/cluster_preview/preview.html has it) and on BMW's parking brake lamp nothing but the album and the ground
        const hood = (x) => { const u = Math.abs(x - 960); return u < 650 ? 68 * Math.pow(u / 650, 3) : u < 710 ? 68 + (u - 650) * 0.53 : 100 + (u - 710) * 0.267; };
        Object.keys(s.L).filter((k) => ['ground', 'art', 'm_art', 'start'].indexOf(k) < 0).forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(!(l.x < 1908 && l.x + l.w > 1838 && l.y < 274 && l.y + l.h > 201), k + ' on the parking brake lamp'); if (/^([sn][0-9]+|spd_unit|shift|n_card|mask)$/.test(k)) [l.x + (k[0] === 's' && /[0-9]/.test(k) ? 20 : 0), l.x + l.w - (/^n[0-9]/.test(k) ? 20 : 0)].forEach((x) => assert.ok(l.y >= hood(x), k + ' under the hood')); });
        clear(); assert.strictEqual(uni(s, 'ground', 'u_sign'), '1'); { const h = f.ops('host').slice(-1)[0]; assert.ok(h.y + h.h <= R.SIGN.y - R.SIGN.r && h.x === R.MAP.x && h.w === R.MAP.w, 'the map above the sign'); }
        // the values: the car's, or "--", or not there
        assert.deepStrictEqual(['speed', 'gear', 'unit', 'o0', 'o1', 'o2', 's8', 's4'].map((k) => s.said[k]), ['0', 'P', 'km/h', '50', '100', '150', '260', '120']); assert.strictEqual(uni(s, 'fuel', 'u_fill'), '-1', 'no fuel signal: no level'); assert.strictEqual(uni(s, 'oil', 'u_fill'), '0.4');
        assert.ok(['b_clock', 'b_pump', 'b_range', 'b_far', 'b_temp', 'b_deg'].every((k) => !s._on(k))); assert.strictEqual(uni(s, 'ground', 'u_line').split(/[ ,]+/).join(), '0,1,0', 'BMW\'s own line where we have no value');
        s.update(Object.assign({}, V0, { clock: '17:15', range: 1050, outside: '-4.5', farUnit: 'km', fuel: 0.5, fuelL: 34 }), MEDIA, NAV); await sleep(40); clear(); assert.deepStrictEqual(['b_clock', 'b_half', 'b_range', 'b_far', 'b_temp', 'b_deg'].map((k) => s.said[k]), ['17:15', '', '1050', 'km', '-4.5', '\u00b0C']); assert.strictEqual(uni(s, 'fuel', 'u_fill'), '0.5');
        s.update(Object.assign({}, V0, { speed: null, speedNow: null, speedUnit: 'mph', gear: '', oil: null, oilC: null, tempUnit: '\u00b0F' }), MEDIA, NAV); await sleep(40); assert.deepStrictEqual(['speed', 'gear', 'unit', 'o0', 'o1', 'o2', 's8', 's4'].map((k) => s.said[k]), ['--', '-', 'mph', '120', '210', '300', '200', '80']); assert.strictEqual(uni(s, 'oil', 'u_fill'), '-1');
        for (const q of [['8', 'R'], ['88', 'N'], ['288', 'M8'], ['188', 'D4']]) { s.update(Object.assign({}, V0, { speed: q[0], gear: q[1] }), MEDIA, NAV); ['speed', 'gear'].forEach((k, i) => { const l = s.L[k]; assert.ok(l.font.measure(q[i], l.size).width <= l.r[2] + 1, k + ' ' + q[i] + ' is not cut'); }); }
        // the speed's fill follows the speed, the revs' the revs; the shift point
        { const last = (v) => Number(f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V[v].ref).slice(-1)[0].m.v); s.update(V0, MEDIA, NAV); s.speed(60, 60); s.rpm(4000); await sleep(900); assert.ok(Math.abs(last('spd') - R.speedPart(60, 'km/h')) < 0.004 && Math.abs(last('rpm') - 0.5) < 0.004, last('spd') + ' ' + last('rpm')); }
        s.rpm(6900); await sleep(30); assert.strictEqual(uni(s, 'tach', 'u_shift'), '1'); s.rpm(800); await sleep(30); assert.strictEqual(uni(s, 'tach', 'u_shift'), '0');
        // BCS NAV: its card and arrival time over the map; the phone's map gone: dark, and said so
        { const px = (h) => Buffer.alloc(360 * h * 4, 255); s.update(V0, null, { live: true, msg: '', sub: '', card: px(56), eta: px(30), cardId: 7 }); assert.ok(s._on('n_card') && s._on('n_eta')); s.update(V0, null, { live: false, msg: 'NO PHONE MAP', sub: 'Start CarPlay', card: null, eta: null, cardId: 8 }); await sleep(60); assert.ok(!s._on('n_card') && s.said.n_msg === 'NO PHONE MAP' && s.V.none.is && s.V.none.is[0] === 1, 'the map covered'); }
        // the BC button's pages; off at once; the map given back
        for (const pg of ['media', 'g', 'trip', 'nav']) { s.next(); await sleep(450); assert.strictEqual(s.page, pg); assert.strictEqual(f.ops('host').slice(-1)[0].shown === 0, pg !== 'nav', pg); }
        s.show(false, true); assert.strictEqual(s.state, 'ready'); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => !l.visible), 'all off at once'); assert.ok(f.ops('unhost').length >= 1); s.show(true); await until(() => s.state === 'shown', 9000, 'and back'); s.close(); f.close();
        for (const red of [5000, 6500, 7250, 8500]) { const f2 = await fake.start(S('rr')), q = make(S('rr'), { theme: 'mroad', redline: red, shift: red - 300 }), n = T.revMax(red) / 1000; q.update(V0, MEDIA, NAV); await until(() => q.state === 'ready', 5000, 'ready'); assert.strictEqual(Object.keys(q.L).filter((k) => /^n[0-9]+$/.test(k)).length, n + 1); assert.ok(f2.ops('uniform').some((m) => m.name === 'u_red' && Math.abs(Number(m.v) - red / T.revMax(red)) < 0.001)); assert.strictEqual(f2.ops('uniform').filter((m) => m.name === 'u_y')[0].v.split(/[ ,]+/).filter((v) => Number(v) > 0).length, n + 1, 'a mark a thousand'); q.close(); f2.close(); }
        // the baked picture and the numerals are of the theme as it is now
        { const B = require(path.join(A, 'art_mroad')), j = JSON.parse(cp.execFileSync('node', [path.join(ROOT, 'tools', 'mroad_bake.js')], { maxBuffer: 1 << 28 })); assert.deepStrictEqual([B.w, B.h, B.at], [j.aw, j.ah, j.at], 'run tools/mroad_bake.py'); '0123456789PRNDMS/:-+.'.split('').forEach((c) => assert.ok(fonts().mrnum.glyphs.has(c.charCodeAt(0)), c)); }
        console.log('ok   M Road: BMW\'s lamps, gear and sign free, the car\'s values or none, both scales, BCS NAV, pages, off at once; the test picture not in the app');
    }
    /* ---------- BLACK UNIT 01: the art follows the revs, the instruments do not wait for it ---------- */
    {
        const B = require(path.join(A, 'black_unit_01')), MESH = require(path.join(A, 'mesh_black_unit_01')), src = fs.readFileSync(path.join(A, 'black_unit_01.js'), 'utf8');
        // the revs to the pose
        assert.deepStrictEqual([null, 0, 900, 970, 2600, 3600, 6600, 8000].map(B.poseAt), [0, 0, 0, 0, 1, 1, 2, 2]); for (let r = 0, was = 0; r <= 9000; r += 10) { const p = B.poseAt(r); assert.ok(p >= was && p <= 2); was = p; }
        const run = (m, fn, from, to, hz) => { const out = []; for (let t = from; t < to; t += 1000 / (hz || 60)) { m.aim(fn(t)); m.step(t); out.push(m.pose); } return out; };
        const settle = (m, rpm, t) => run(m, () => rpm, t, t + 4000);
        assert.ok(B.poseAt(1300) > 0.2 && B.poseAt(1600) > 0.7, 'he is seen to rise between 1000 and 2000 (the owner, 1.33.0)'); assert.deepStrictEqual([B.MOVE.soft, B.MOVE.band, B.MOVE.second, B.MOVE.up, B.MOVE.down, B.MOVE.over], [110, 60, 80, 2.6, 1.7, 1.25]);
        for (const [rpm, pose] of [[900, 0], [3000, 1], [7500, 2]]) { const m = new B.Motion(); settle(m, 750, 0); settle(m, rpm, 4000); assert.deepStrictEqual([m.pose, m.step(9000)], [pose, true], rpm + ': the plate itself, and at rest'); }
        // trembling by 50 rpm to both sides, anywhere: once settled it stands still
        for (const rpm of [1000, 3000, 3150, 4000, 5000, 6500, 6600, 7400]) for (const from of [750, 7800]) { const m = new B.Motion(); settle(m, from, 0); run(m, (t) => rpm + 50 * Math.sin(t / 37), 4000, 9000); const q = run(m, (t) => rpm + 50 * Math.sin(t / 37), 9000, 15000); assert.ok(q.every((x) => Math.abs(x - q[0]) < 0.002), rpm + ' from ' + from + ': trembles'); }
        // the owner's sequences: never quicker than MOVE, no jump, no turning round on the way, back from where it stands, the same at 30, 60 and 120 pictures a second
        const seq = { '900 7500 900': [[0, 900], [600, 900], [2600, 7500], [4600, 7500], [6600, 900], [9500, 900]], '900 4000 7500': [[0, 900], [500, 900], [1500, 4000], [3500, 4000], [4500, 7500], [7500, 7500]], '7500 3500 6500': [[0, 7500], [3000, 7500], [3300, 3500], [3900, 3500], [4500, 6500], [8000, 6500]], blips: [[0, 900]].concat([].concat.apply([], [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [[500 + k * 500, 900], [650 + k * 500, 6500], [850 + k * 500, 1500]])), [[5000, 900], [8000, 900]]), shifts: [[0, 3000], [1500, 6800], [1600, 4600], [3000, 6800], [3100, 4900], [4500, 6900], [4700, 3000], [4900, 4400], [6000, 2500], [6200, 3900], [9000, 3900]] };
        const at_ = (k) => (t) => { let i = 0; while (i < k.length - 2 && k[i + 1][0] <= t) i++; const a = k[i], b = k[i + 1]; return a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))); };
        Object.keys(seq).forEach((n) => { const k = seq[n], end = k[k.length - 1][0], all = [30, 60, 120].map((hz) => { const m = new B.Motion(), q = run(m, at_(k), 0, end, hz), dt = 1 / hz; q.reduce((a, x, i) => { if (!i) return x; assert.ok(x - a <= B.MOVE.up * dt + 1e-9 && a - x <= B.MOVE.down * dt + 1e-9, n + ' at ' + hz + ': a jump of ' + (x - a)); return x; }, 0); assert.strictEqual(q[q.length - 1], B.poseAt(k[k.length - 1][1] === 900 ? 900 : m.held), n + ': there in the end'); return q; });
            for (let i = 0; i < all[0].length - 1; i++) assert.ok(Math.abs(all[0][i] - all[2][i * 4]) < 0.07 && Math.abs(all[1][i * 2] - all[2][i * 4]) < 0.035, n + ': the same at every picture rate'); });
        { const q = run(new B.Motion(), at_(seq['900 7500 900']), 0, 9500), top = q.indexOf(Math.max.apply(null, q)); q.reduce((a, x, i) => { assert.ok(i <= top ? x >= a - 1e-9 : x <= a + 1e-9, 'up is up, down is down'); return x; }, 0); assert.strictEqual(q[top], 2); }
        { const m = new B.Motion(); settle(m, 7500, 0); const a = run(m, () => 900, 4000, 4500), was = m.pose, b = run(m, () => 7500, 4500, 4520); assert.ok(was > 0.8 && was < 1.9 && Math.abs(b[0] - was) < 0.04, 'turned round in the middle: on from there'); assert.ok(a.length); }
        // pictures and points by the one number; no second value, no threshold between them, nothing decoded or sent anew while it moves
        assert.ok(!/u_face/.test(B.FS(true) + B.VS) && /uniform float u_pose/.test(B.FS(true)) && /smoothstep\(0[.]3, 0[.]74, t\)/.test(B.FS(true)) && B.VALUES.join() === 'pose,kick,fire');
        // a gear up, sure: higher, moving, the revs fallen. A gear down, a kickdown, P to D, a blip: none
        { const go = (list) => { const u = new B.Upshift(); let n = 0; list.forEach((q) => { if (u.step(q[1], q[2], q[3] !== false, q[0])) n++; }); return n; };
          assert.strictEqual(go([[0, 'D2', 5000], [100, 'D2', 5600], [200, 'D3', 5650], [260, 'D3', 5200], [320, 'D3', 4300], [400, 'D3', 4200]]), 1); assert.strictEqual(go([[0, 'M4', 4200], [100, 'M3', 4300], [200, 'M3', 5600], [300, 'M3', 5000]]), 0, 'down');
          assert.strictEqual(go([[0, 'D2', 3000], [100, 'D3', 3000], [500, 'D3', 3050], [900, 'D3', 2500]]), 0, 'the revs did not follow in time'); assert.strictEqual(go([[0, 'P', 900], [100, 'D1', 900], [200, 'D1', 600]]), 0); assert.strictEqual(go([[0, 'D1', 2000, false], [100, 'D2', 1500, false]]), 0, 'standing'); assert.strictEqual(go([[0, 'D2', 5000], [100, 'D3', 5000], [150, 'D2', 4500]]), 0, 'taken back'); assert.strictEqual(go([[0, 'D2', 5000], [100, 'D3', null], [150, 'D3', 4500]]), 0, 'no revs, not sure'); }
        // the speed's scale: even, for every top and unit; the art's points: none past its edge, the edge itself still
        ['km/h', 'mph'].forEach((u) => ['260', '300', '330'].forEach((top) => { const q = B.topOf(top, u), k = 1 / q[0]; assert.strictEqual(q[0] % q[1], 0); for (let v = 0; v <= q[0]; v++) assert.ok(Math.abs(B.speedPart(v, u, top) - v * k) < 1e-4, 'even'); assert.strictEqual(B.speedPart(999, u, top), 1); })); assert.deepStrictEqual([B.speedPart(null, 'mph', '330'), B.topOf('x', 'km/h')[0]], [0, 330]);
        { const g = B.geometry(MESH), n = (MESH.gx + 1) * (MESH.gy + 1); assert.ok(g.positions.length === 3 * n && g.normals.length === 3 * n && g.texcoords.length === 2 * n && g.indices.every((i) => i < n)); for (let i = 0; i < n; i++) { const x = i % (MESH.gx + 1), y = Math.floor(i / (MESH.gx + 1)); if (!x || !y || x === MESH.gx || y === MESH.gy) assert.ok(MESH.p0[2 * i] === MESH.p1[2 * i] && MESH.p2[2 * i + 1] === MESH.p1[2 * i + 1] && (MESH.body[i] === 0 || y === MESH.gy), 'the edge'); }
          for (let q = 0; q <= 2; q += 0.05) { const P = (i) => (q <= 1 ? [0, 1].map((k) => MESH.p0[2 * i + k] * (1 - q) + MESH.p1[2 * i + k] * q) : [0, 1].map((k) => MESH.p1[2 * i + k] * (2 - q) + MESH.p2[2 * i + k] * (q - 1))); for (let i = 0; i < g.indices.length; i += 3) { const a = P(g.indices[i]), b = P(g.indices[i + 1]), c = P(g.indices[i + 2]); assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0, 'no point passes another at pose ' + q.toFixed(2)); } }
          assert.strictEqual(fs.statSync(path.join(A, 'art_black_unit_01.pack')).size, MESH.size); }
        assert.ok(!/master[.]png/.test(src.replace(/\/\*[^]*?\*\//g, '')) && fs.readdirSync(A).every((n) => !/^master|^(900|4000|7500)[.]png/.test(n)), 'the reference is not in the app');
        // its places on the panel, and BMW's
        const V0 = Object.assign({}, VAL, { speed: 0, speedNow: 0, rpm: 900, gear: 'P', moving: false, clock: '14:28', range: 356, farUnit: 'km', fuel: 0.7, coolant: 92, coolantC: 92, modeName: 'SPORT' }), f = await fake.start(S('bu')), s = make(S('bu'), { theme: 'black_unit_01', page: 'empty', pages: ['trip', 'nav', 'media', 'g', 'power', 'temps', 'empty'], sign: true, end: true, speed_top: '330' });
        const uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v, last = (v) => Number(f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V[v].ref).slice(-1)[0].m.v), on = (k) => s._on(k);
        s.update(V0, MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, 'shown'); await sleep(200);
        { const at = (k) => { const l = f.layers.get(s.L[k].ref); return [l.x + l.w / 2, l.y + l.h / 2]; }; ['dialL', 'scaleL'].forEach((k) => assert.deepStrictEqual(at(k), [310, 325])); ['dialR', 'scaleR', 'tach'].forEach((k) => assert.deepStrictEqual(at(k), [1610, 325])); ['footL', 'footM', 'footR'].forEach((k) => assert.strictEqual(f.layers.get(s.L[k].ref).y, 650)); }
        Object.keys(s.L).filter((k) => ['ground', 'start', 'end'].indexOf(k) < 0).forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720, k + ' inside'); [[505, 656, 700, 720], [B.GEAR.x0, B.GEAR.y, B.GEAR.x1, 720]].forEach((z) => assert.ok(!(l.x < z[2] && l.x + l.w > z[0] && l.y < z[3] && l.y + l.h > z[1]), k + ' ' + [l.x, l.y, l.w, l.h] + ' on BMW\'s ' + z)); });
        assert.ok(Object.keys(s.L).every((k) => ['u_live', 'u_rev'].every((n) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === n))), 'stuck: everything goes'); assert.strictEqual(uni('art', 'u_sign'), '1', 'the speed limit sign\'s opening');
        require(path.join(A, 'black_unit_01')).NEED.forEach((k) => assert.ok(s.L[k], 'a part it needs: ' + k)); assert.deepStrictEqual(s.broken(), []);
        const bytes = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 2 : m.format === 'etc2rgba' ? 1 : m.format === 'etc2rgb' ? 0.5 : 8), 0); assert.ok(bytes <= 8 * 1048576, (bytes / 1048576).toFixed(2) + ' MB'); assert.ok(Object.keys(s.L).length <= 64 && f.ops('asset').length <= 16, Object.keys(s.L).length + ' layers, ' + f.ops('asset').length + ' assets');
        s.pages.forEach((pg) => { const set = new Set(Object.keys(s.L).filter((k) => ['start', 'end', 'turn', 'car'].indexOf(k) < 0 && (!s.L[k].page || s.L[k].page.split(' ').indexOf(pg) >= 0)).map((k) => f.layers.get(s.L[k].ref).fs)); assert.ok(set.size <= require(path.join(A, 'scene')).FIRST, pg + ': ' + set.size + ' shaders'); });
        // the figures at once, the art behind them; redline and shift point steady
        s.rpm(4000); assert.strictEqual(s.said.rev, '4000', 'the figure in the same moment'); s.speed(86, 86); assert.strictEqual(s.said.speed, '86'); await sleep(120); assert.ok(last('rpm') > 0.2 && last('pose') / 2 < last('rpm') * 0.6, 'the needle leads, the art follows: ' + last('rpm') + ' ' + last('pose')); await sleep(3000); assert.ok(Math.abs(last('pose') - B.poseAt(4000 - B.MOVE.band)) < 0.002);
        { const n = f.log.length; await sleep(500); assert.ok(f.log.slice(n).filter((e) => e.m && e.m.op === 'value').length === 0, 'at rest nothing is sent'); }
        { const n = f.log.length; s.rpm(7500); await sleep(2500); assert.deepStrictEqual([last('pose'), uni('tach', 'u_shift'), uni('scaleR', 'u_shift')], [2, '1', '1']); const e = f.log.slice(n).filter((q) => q.m && q.m.op === 'value' && q.m.ref === s.V.pose.ref), w = e.map((q) => Number(q.m.v)); w.reduce((a, x) => { assert.ok(x >= a, 'one way, no flicker'); return x; }, 0); const hz = (e.length - 1) / (e[e.length - 1].t - e[0].t) * 1000; assert.ok(hz > 50 && hz < 66, 'about 60 a second: ' + hz.toFixed(1)); assert.ok(f.log.slice(n).every((q) => !q.px && !(q.m && /asset|mesh|part|layer/.test(q.m.op))), 'no picture and no points sent anew'); assert.ok(s.flasher && f.ops('uniform').some((m) => m.ref === s.L.art.ref && m.name === 'u_shift' && String(m.v) === '1'), 'the lights round the dials flash, the eyes are red'); }
        assert.strictEqual(Number(uni('scaleR', 'u_red')), 0.875, 'the redline as set');
        // a gear up: 120 ms, the art alone. A gear down: none
        { const D1 = (g, r) => Object.assign({}, V0, { gear: g, rpm: r, moving: true, speed: 60, speedNow: 60 }), kicks = () => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.kick.ref).map((e) => [e.t, Number(e.m.v)]); s.update(D1('D2', 6000), MEDIA, NAV); s.rpm(6000); await sleep(60); const n0 = kicks().length; s.update(D1('D3', 6000), MEDIA, NAV); s.rpm(4300); await sleep(260); const k = kicks().slice(n0); assert.ok(k.length >= 4 && k[k.length - 1][1] === 0 && Math.max.apply(null, k.map((q) => q[1])) > 0.7 && k[k.length - 1][0] - k[0][0] <= 160, JSON.stringify(k)); assert.ok(f.ops('link').filter((m) => m.value === s.V.kick.ref).every((m) => m.ref === s.L.art.ref), 'the instruments stand still'); const n = kicks().length; s.update(D1('D2', 4300), MEDIA, NAV); s.rpm(5800); await sleep(60); s.rpm(5200); await sleep(200); assert.strictEqual(kicks().length, n, 'down: none'); }
        // signals gone: "--", the needle to 0, the art to idle; BMW's own line where a value is not given
        s.update(Object.assign({}, V0, { rpm: null, coolant: null, coolantC: null, range: null, fuel: null, clock: null }), MEDIA, NAV); await sleep(2600); assert.deepStrictEqual([s.said.rev, last('rpm'), last('pose')], ['--', 0, 0]); assert.ok(!on('footL') && !on('footR') && !on('clock') && !on('b_cool') && !on('b_range')); assert.strictEqual(uni('ground', 'u_line').split(/[ ,]+/).join(), '0,1,0');
        s.update(Object.assign({}, V0, { speed: null, speedNow: null, speedUnit: 'mph', farUnit: 'mi' }), MEDIA, NAV); await sleep(40); assert.deepStrictEqual([s.said.speed, s.said.unit, s.said.s11, s.said.s12, Number(uni('scaleL', 'u_n'))], ['--', 'mph', '220', '', 11]); s.update(V0, MEDIA, NAV); await sleep(20); assert.strictEqual(s.said.s11, '330');
        // the arrows from the car's own lamps alone; doors and belts in the name's place
        assert.ok(!on('turn')); assert.strictEqual(new D.CarData({}).now({ speed: 'kmh', temp: 'c', power: 'ps' }).turn, null, 'no signal known: none'); s.update(Object.assign({}, V0, { turn: [1, 0] }), MEDIA, NAV); await sleep(20); assert.ok(on('turn') && uni('turn', 'u_on').split(/[ ,]+/).join() === '1,0'); s.update(V0, MEDIA, NAV); assert.ok(!on('turn'));
        assert.ok(on('title') && !on('car') && !on('b_mode')); s.update(Object.assign({}, V0, { doors: [0, 0, 0, 0, 0, 1] }), MEDIA, NAV); await sleep(20); assert.ok(!on('title') && on('car') && on('b_mode') && s.said.b_mode === 'Boot Opened'); s.update(Object.assign({}, V0, { belts: [2, -1, -1, -1] }), MEDIA, NAV); await sleep(20); assert.ok(on('car') && !on('title') && !on('b_mode') && uni('car', 'u_belt').split(/[ ,]+/)[0] === '2', 'a belt open: red on the car'); s.update(Object.assign({}, V0, { belts: [1, -1, -1, -1] }), MEDIA, NAV); assert.ok(on('title') && !on('car'));
        // the BC button; the map's opening
        for (const pg of ['trip', 'nav', 'media', 'g', 'power', 'temps', 'empty']) { s.next(); await sleep(450); assert.strictEqual(s.page, pg); assert.deepStrictEqual([uni('art', 'u_nav'), uni('art', 'u_dim')], [pg === 'nav' ? '1' : '0', pg === 'empty' ? '0' : '1']); }
        s.show(false, true); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => !l.visible), 'all off at once'); { const n = f.log.length; await sleep(300); assert.ok(f.log.length - n <= 1, 'off: nothing sent'); } s.show(true); await until(() => s.state === 'shown', 9000, 'and back'); s.close(); f.close();
        // still: one plate, no movement, the instruments as ever. Another theme and back: all of it given back
        { const f2 = await fake.start(S('bs')), q = make(S('bs'), { theme: 'black_unit_01', page: 'empty', pages: ['empty'], motion: false }); q.update(V0, MEDIA, NAV); q.show(true); await until(() => q.state === 'shown', 9000, 'still'); q.rpm(7500); await sleep(700); assert.strictEqual(f2.ops('asset').filter((m) => m.format === 'etc2rgb').length, 1); const v = f2.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === q.V.pose.ref).map((e) => Number(e.m.v)); assert.deepStrictEqual([v[v.length - 1], q.said.rev], [1, '7500']); q.close(); await until(() => f2.layers.size === 0, 2000, 'nothing left');
          for (const th of ['msport', 'black_unit_01', 'anya', 'black_unit_01']) { const z = make(S('bs'), { theme: th, page: 'empty', pages: ['trip', 'empty'] }); z.update(V0, MEDIA, NAV); z.show(true); await until(() => z.state === 'shown', 9000, th); z.close(); await until(() => f2.layers.size === 0, 2000, th + ' gone'); } f2.close(); }
        for (const red of [5000, 6500, 7250, 8500]) { const f3 = await fake.start(S('br')), q = make(S('br'), { theme: 'black_unit_01', redline: red, shift: red - 300 }), n = T.revMax(red) / 1000; q.update(V0, MEDIA, NAV); await until(() => q.state === 'ready', 5000, 'ready'); assert.deepStrictEqual([q.said['n' + n], q.said['n' + (n + 1)], Number(f3.ops('uniform').filter((m) => m.ref === q.L.scaleR.ref && m.name === 'u_red').slice(-1)[0].v)], [String(n), undefined, Math.round(red / n) / 1000]); q.close(); f3.close(); }
        console.log('ok   BLACK UNIT 01: poses with the revs, still at every threshold, back on lift, upshifts sure, figures at once, signals gone, BMW\'s places free, still art; the renderer\'s memory: ' + (bytes / 1048576).toFixed(2) + ' of 16 MB');
    }
    // ANYA: she stays and moves while driving, as long as gear and speed are known and nothing warns; the figure is a still picture; no name on the display; what the car says, at once
    {
        const th = 'anya', R = require(path.join(A, th)), CT = require(path.join(A, 'anya_controller')), C = require(path.join(A, 'character')), src = fs.readFileSync(path.join(A, th + '.js'), 'utf8').replace(/\/\*[^]*?\*\//g, '').replace(/\/\/.*$/gm, ''), chr = require(path.join(A, 'character_anya')); let shot, tex;
        assert.ok(!T.THEMES[th].parked && R.STEADY, 'no value run up at the start'); assert.ok(!/nicole|zenless|hoyo/i.test(JSON.stringify(chr.json) + src));
        // the owner's own test of his controller, on ours; and the same numbers as his, step by step
        { const s = { valid: true, fresh: true, gear: 'P', speed: 0, criticalWarning: false, rpm: 800, redline: 7000 }, c = new CT.Controller(); assert.ok(CT.gate(s)); let was = 0; for (let i = 0; i < 300; i++) { const q = c.update(Object.assign({}, s, { rpm: 800 + i * 20 }), 1 / 30); assert.ok(q.breath >= 0 && q.breath <= 1 && Math.abs(q.breath - was) < 0.05, 'no jump'); was = q.breath; } assert.ok(CT.parameters(1).period < CT.parameters(0).period);
          for (const q of [{ gear: 'D' }, { speed: 1 }, { fresh: false }, { criticalWarning: true }, { rpm: NaN }, { redline: 0 }, { valid: false }]) assert.strictEqual(c.update(Object.assign({}, s, q), 1 / 30).enabled, false);
          const given = path.join(ROOT, 'tools', 'character', 'anya', 'in', 'controller.js'); if (fs.existsSync(given)) { const G = require(given), a = new G.Controller(), b = new CT.Controller(); for (let i = 0; i < 900; i++) { const v = Object.assign({}, s, { rpm: 3500 + 3500 * Math.sin(i / 70) }), x = a.update(v, 1 / 30), y = b.update(v, 1 / 30); ['breath', 'glow', 'energy'].forEach((k) => assert.strictEqual(x[k], y[k], k + ' ' + i)); } } }
        const ok = { fresh: true, still: true, moving: false, gear: 'P', speed: 0, rpm: 800 }; assert.strictEqual(R.calm(ok), true); [{ gear: 'D1' }, { gear: '' }, { gear: 'R' }, { gear: 'N' }, { still: false }, { moving: true }, { fresh: false }, { warning: true }, { rpm: NaN }].forEach((q) => assert.strictEqual(R.calm(Object.assign({}, ok, q)), false, JSON.stringify(q))); assert.strictEqual(R.calm(null), false);
        assert.ok(R.calm(Object.assign({}, ok, { rpm: null })), 'engine off'); assert.ok(R.calm({ gear: 'P', moving: false, fresh: false, welcome: true, rpm: null }) && !R.calm({ gear: 'D1', moving: false, fresh: false, welcome: true }), 'just unlocked: P must be said');
        // the picture: whole, its colours as they are; the net (the owner, 2026-12-26): 10 pixels of breath (8 before 1.32.0) at the shoulders and the chest alike, never more there than at the shoulders, nothing at the waist, the head's shape kept
        { const c = C.load(QUIET, './character_anya'), g = C.geometry(c), k = c.place[2] / c.canvas[0], N = c.net; assert.ok(c.layers.length === 2 && c.layers[0].name === 'base' && !c.layers[0].light && c.layers[1].light === 1 && Math.abs(k - c.place[3] / c.canvas[1]) < 0.001, 'not stretched'); tex = (c.px.length >> 10) + ' KB';
          const rise = [], at = (x, y) => { let best = null, d = 1e9; for (let i = 0; i < 625; i++) { const q = Math.hypot(g.positions[3 * i] - x, g.positions[3 * i + 1] - y); if (q < d) { d = q; best = i; } } return { up: -g.colors[4 * best + 2] * k, side: g.colors[4 * best + 1] * k, hair: g.colors[4 * best], head: g.colors[4 * best + 3] }; };
          for (let i = 0; i < 625; i++) { rise.push(-g.colors[4 * i + 2] * k); assert.ok(Math.abs(g.colors[4 * i + 1]) * k < 1.65, 'aside'); } assert.ok(Math.max.apply(null, rise) > 9.9 && Math.max.apply(null, rise) <= 10.01 && Math.min.apply(null, rise) >= 0);
          const sh = at(600, 440).up, ch = [[830, 600], [960, 600], [1080, 600], [960, 680]].map((q) => at(q[0], q[1])); ch.forEach((q) => assert.ok(q.up <= sh + 0.7 && q.up > 8.2 && q.hair < 0.02 && q.head < 0.02, 'the upper body as one: ' + JSON.stringify(q))); assert.ok(at(900, 940).up < 0.05, 'the waist');
          const F = [[780, 200], [980, 200], [780, 330], [980, 330], [880, 260]].map((q) => at(q[0], q[1])); F.forEach((q) => assert.ok(q.up < 3.7 && Math.abs(q.up - F[0].up) < 0.43 && q.head > 0.9 && q.hair < 0.03, 'her face moves whole: ' + JSON.stringify(q))); assert.ok(at(150, 700).hair > 0.8 && N.turn * 180 / Math.PI <= 1.601);
          { const J = Number(/const JUMP = (\d+)/.exec(fs.readFileSync(path.join(A, 'character.js'), 'utf8'))[1]); assert.ok(J * k * 1.1 < 18, 'never up out of the frame\'s line'); const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, mx = (a, b, t) => a + (b - a) * t, up = (i, u) => { const y = g.positions[3 * i + 1] / c.canvas[1], q = g.colors; return mx(mx(mx(u[1], u[0], sm(0.66, 0.96, y)), u[2], q[4 * i + 3]), u[3], q[4 * i]); }; for (let t = 0; t < 0.9; t += 0.02) { const u = CT.LATE.map((l) => CT.path(t - l)); for (let i = 0; i < 24 * 24 * 6; i += 3) { const v = [0, 1, 2].map((e) => g.indices[i + e]), P2 = (q, on) => [g.positions[3 * q], g.positions[3 * q + 1] - (on ? J * up(q, u) : 0)], A3 = (z) => (z[1][0] - z[0][0]) * (z[2][1] - z[0][1]) - (z[2][0] - z[0][0]) * (z[1][1] - z[0][1]), z = A3(v.map((q) => P2(q, true))) / A3(v.map((q) => P2(q, false))); assert.ok(z > 0.6 && z < 1.4, 'the hop pulls her: ' + z.toFixed(2)); } } }
          // no triangle turns over or is pulled out of shape at the ends of all movements together
          const P = (i, b, t, h) => { const n = g.normals[3 * i + 2], x = g.positions[3 * i], y = g.positions[3 * i + 1], q = g.colors, a = N.turn * t; return [x + q[4 * i] * N.sway[0] * Math.sin(h - n) + q[4 * i + 1] * b - q[4 * i + 3] * (y - N.neck[1]) * a, y + q[4 * i] * (N.sway[1] * Math.cos(h - n) - N.lift) + q[4 * i + 2] * b + q[4 * i + 3] * (x - N.neck[0]) * a]; };
          for (const m of [[1, 0.65, 0], [1, 0.65, 1.6], [0, -0.35, 3.1], [1, -0.35, 4.7]]) for (let i = 0; i < 24 * 24 * 6; i += 3) { const t = [0, 1, 2].map((e) => g.indices[i + e]), A2 = (z) => (z[1][0] - z[0][0]) * (z[2][1] - z[0][1]) - (z[2][0] - z[0][0]) * (z[1][1] - z[0][1]), was = A2(t.map((v) => [g.positions[3 * v], g.positions[3 * v + 1]])), is = A2(t.map((v) => P(v, m[0], m[1], m[2]))); assert.ok(is / was > 0.72 && is / was < 1.3, 'pulled: ' + (is / was).toFixed(2)); }
          const j = JSON.parse(JSON.stringify(chr.json)); j.layers[0].sway = { from: [0, 0], to: [9, 9] }; assert.throws(() => C.check(j), /still/); j.layers[0].sway = undefined; j.bones[0].idle = { turn: 1 }; assert.throws(() => C.check(j), /still/); { const z = JSON.parse(JSON.stringify(chr.json)); z.net.breath[1] = 30; assert.throws(() => C.check(z), /too much/); z.net.breath[1] = 9; z.net.hair.pop(); assert.throws(() => C.check(z), /net/); } assert.ok(/c\.rgb \* c\.a, c\.a\) \* k/.test(fs.readFileSync(path.join(A, 'character.js'), 'utf8')), 'its colours as they are'); }
        // the movement: from the picture as it is, never a jump, in quicker than out; gone where P is not sure
        { const m = CT.make(), d = { fresh: true, still: true, moving: false, gear: 'P', speed: 0, rpm: 750 }; let was = m.next(d, 7000, 1 / 30, 2.39, false), up = 0, down = 0; assert.deepStrictEqual([was.pulse[0]].concat(was.move), [0, 0, 0, 0]); for (let i = 0; i < 900; i++) { const q = m.next(d, 7000, 1 / 30, 0, false); q.move.concat(q.pulse).forEach((v, n) => assert.ok(Math.abs(v - was.move.concat(was.pulse)[n]) < 0.07 && Math.abs(v) <= 1, 'no jump')); if (q.pulse[0] > was.pulse[0]) up++; else if (q.pulse[0] < was.pulse[0]) down++; was = q; } assert.ok(up < down * 0.85, up + ' ' + down); const none = { pulse: [0, 0, 0], move: [0, 0, 0], ease: 0, jump: [0, 0, 0, 0] }, go = Object.assign({}, d, { gear: 'D1', speed: '12', still: false, moving: true }); { let lo = 1, hi = 0; for (let i = 0; i < 300; i++) { const q = m.next(i % 60 < 20 ? Object.assign({}, d, { still: false }) : go, 7000, 1 / 30, 0, false); q.move.concat(q.pulse).forEach((v, n) => assert.ok(Math.abs(v - was.move.concat(was.pulse)[n]) < 0.07, 'driving off, no jump')); lo = Math.min(lo, q.pulse[0]); hi = Math.max(hi, q.pulse[0]); assert.strictEqual(q.ease, 0); was = q; } assert.ok(lo < 0.02 && hi > 0.98, 'she breathes on, driving, and where a standing car repeats no speed: ' + [lo, hi]); }
          // the revs fall: fireflies, quickly there, slowly gone; rising, steady or a wobble at idle: none
          { const m2 = CT.make(), at = (r) => m2.next(Object.assign({}, go, { rpm: r }), 7000, 1 / 30, 0, false).ease; let top = 0, r = 3000, e; for (let i = 0; i < 40; i++) assert.strictEqual(at(r += 80), 0, 'rising'); for (let i = 0; i < 30; i++) top = Math.max(top, at(r -= 110)); assert.ok(top > 0.9, 'falling: ' + top); for (let i = 0; i < 110; i++) e = at(r); assert.strictEqual(e, 0, 'gone'); for (let i = 0; i < 90; i++) assert.ok(at(r + 15 * Math.sin(i / 3)) < 0.05, 'idle'); }
          // the revs go up (1.32.0): hop after hop, a good second apart (1.35.0), one through her from below: hips, upper body, head, hair; the same revs, falling ones or idle: none
          { const hops = (rate) => { const m3 = CT.make(), at = (r) => m3.next(Object.assign({}, d, { rpm: r }), 7000, 1 / 30, 0, false).jump; for (let i = 0; i < 90; i++) assert.deepStrictEqual(at(780 + 15 * Math.sin(i / 3)), [0, 0, 0, 0], 'idle'); const n = Math.floor(5600 / rate * 30), top = [0, 0, 0, 0]; let c = 0, was = [0, 0, 0, 0]; for (let i = 0; i < n; i++) { const v = at(800 + rate * i / 30); if (was[0] < 0.3 && v[0] >= 0.3) c++; v.forEach((q, k) => { assert.ok(q >= -0.35 && q <= 1.1 && Math.abs(q - was[k]) < 0.6, 'even: ' + v); top[k] = Math.max(top[k], q); }); was = v; }
              for (let i = 0; i < 40; i++) was = at(6400); assert.deepStrictEqual(was, [0, 0, 0, 0], 'held: she stands'); for (let i = 0; i < 40; i++) assert.deepStrictEqual(at(6400 - i * 100), [0, 0, 0, 0], 'falling'); return { c: c, hz: c / (n / 30), top: top }; };
            const slow_ = hops(1000), quick = hops(4200); assert.ok(slow_.c >= 4 && slow_.c <= 6 && quick.c >= 1 && quick.c <= 2 && slow_.hz < 1 && Math.min.apply(null, quick.top) > 0.8, JSON.stringify([slow_, quick])); const first = (k) => { for (let t = 0; t < 1; t += 0.005) if (CT.path(t - CT.LATE[k]) > 0.5) return t; return 9; }; [1, 2, 3].forEach((k) => assert.ok(first(k) > first(k - 1), 'one after the other')); }
          for (let i = 0; i < 90; i++) m.next(d, 7000, 1 / 30, 0, false); assert.deepStrictEqual(m.next(Object.assign({}, go, { warning: true }), 7000, 1 / 30, 0, false), none, 'a warning: at once'); }
        ['mph', 'kmh'].forEach((u) => { let was = -1; for (let v = 0; v <= R.LEFT[u][8]; v++) { const x = R.speedPart(v, u === 'mph' ? 'mph' : 'km/h'); assert.ok(x > was); was = x; } assert.strictEqual(was, 1); });
        const ALL = ['trip', 'nav', 'media', 'g', 'power', 'temps', 'empty'], V0 = Object.assign({}, VAL, { speed: 0, speedNow: 0, rpm: 750, gear: 'P', moving: false, fresh: true, still: true }), OFF = { live: false, msg: '', sub: '' };
        const f = await fake.start(S('an')), s = make(S('an'), { theme: th, page: 'empty', pages: ALL, sign: true, dataDir: '', start: () => true, end: true }), hers = () => R.PARKED.filter((k) => k !== 'outline').map((k) => f.layers.get(s.L[k].ref).visible).join(''), turned = []; s.on('page', (p) => turned.push(p)); { const u = s.update; s.update = (d, a, b) => u.call(s, Object.assign({}, d), a, b); }
        const uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v, sent = (v) => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V[v].ref).map((e) => String(e.m.v).split(/[ ,]+/).map(Number)), last = (v) => sent(v).slice(-1)[0];
        s.update(V0, MEDIA, OFF); s.show(true); await until(() => s.state === 'start', 9000, 'its start'); { const l = f.layers.get(s.L.start.ref).fs; assert.ok(/cover\(p, 1\.0, u_sign\)/.test(l) && /gearFree\(p\)/.test(l), 'BMW\'s lamps free through all of the start'); } await sleep(400); assert.strictEqual(last('pulse')[1], 0, 'dark first'); assert.strictEqual(last('chr')[0], 0, 'she is not there yet'); await sleep(1650); { const c = last('chr')[0]; assert.ok(c > 0.3 && c < 0.9 && s.state === 'start' && f.layers.get(s.L.outline.ref).visible && last('rpm')[0] === 0, 'she comes, before the gauges: ' + c); } await until(() => s.state === 'shown', 9000, 'shown'); await sleep(60); assert.ok(!f.layers.get(s.L.outline.ref).visible, 'the light round her costs nothing then'); await sleep(900);
        ['rpm', 'spd'].forEach((v) => { const q = sent(v).map((x) => x[0]), top = q.indexOf(Math.max.apply(null, q)); assert.ok(q[top] >= 0.999 && last(v)[0] < 0.12, v + ': up to full and back, once'); q.reduce((a, x, i) => { assert.ok(i <= top ? x >= a - 1e-6 : x <= a + 1e-6, v); return x; }, 0); }); assert.ok(f.ops('uniform').every((m) => m.ref !== s.L.tach.ref || m.name !== 'u_shift' || Number(m.v) === 0) && s.said.speed === '0', 'the figures: the car\'s own'); assert.strictEqual(hers(), '1111'); assert.strictEqual(last('chr')[0], 1);
        assert.ok(f.layers.size <= 64, f.layers.size + ' layers'); { const by = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 2 : /^etc2/.test(m.format) ? 1 : 8), 0); assert.ok(by <= 8 * 1048576, (by / 1048576).toFixed(2) + ' MB'); shot = (by / 1048576).toFixed(2); }
        assert.ok(Object.keys(s.L).every((k) => ['u_live', k === 'character' ? 'u_page' : 'u_rev'].every((n) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === n))), 'stuck: everything goes');
        s.pages.forEach((pg) => { const set = new Set(Object.keys(s.L).filter((k) => ['start', 'end', 'box'].indexOf(k) < 0 && (!s.L[k].page || s.L[k].page.split(' ').indexOf(pg) >= 0)).map((k) => f.layers.get(s.L[k].ref).fs)); assert.ok(set.size <= require(path.join(A, 'scene')).FIRST, pg + ': ' + set.size + ' shaders'); });
        Object.keys(s.L).filter((k) => ['ground', 'start', 'end'].indexOf(k) < 0).forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720, k + ' inside'); [[505, 656, 700, 720], [R.GEAR.x0, R.GEAR.y, R.GEAR.x1, 720]].forEach((z) => assert.ok(!(l.x < z[2] && l.x + l.w > z[0] && l.y < z[3] && l.y + l.h > z[1]), k + ' ' + [l.x, l.y, l.w, l.h] + ' on BMW\'s ' + z)); });
        // the six stages: the lights as the owner's table has them; 30 messages a second
        for (const q of CT.STAGES) { s.rpm(q.at * 7000 || 1); await sleep(1500); const p = last('pulse'); assert.ok(Math.abs(p[1] - q.glow) < 0.02 && Math.abs(p[2] - q.energy) < 0.02, q.at + ': ' + p); } { const n = sent('pulse').length; await sleep(1000); const q = sent('pulse').length - n; assert.ok(q >= 24 && q <= 32, q + ' a second'); }
        // the wheels turn: she stays and moves on, without a jump
        s.rpm(3500); await sleep(900); const n0 = sent('pulse').length - 1, m0 = sent('move').length - 1; s.speed(2, 2.4); await sleep(25); assert.strictEqual(hers(), '1111', 'she stays, and moves'); await sleep(1300); { const q = sent('pulse').slice(n0), w = sent('move').slice(m0); assert.ok(q.length > 24); [q, w].forEach((l) => l.reduce((a, x) => { x.forEach((v, i) => assert.ok(Math.abs(v - a[i]) < 0.16, 'no jump: ' + a + ' > ' + x)); return x; })); assert.ok(new Set(w.map(String)).size > 20, 'moving on'); }
        { const n = sent('ease').length; s.rpm(6200); await sleep(900); s.rpm(3000); await sleep(500); const q = sent('ease').slice(n).map((v) => v[0]); assert.ok(Math.max.apply(null, q) > 0.8, 'the revs fall: fireflies ' + q); await sleep(4200); assert.strictEqual(last('ease')[0], 0, 'and gone'); } assert.ok(s.state === 'shown' && s.page === 'empty' && s.said.speed === '2', 'the gauges');
        s.update(Object.assign({}, V0, { speed: 62, speedNow: 62, moving: true, still: false, gear: 'S3', rpm: 5200 }), MEDIA, NAV); s.rpm(6900); await sleep(200); assert.ok(hers() === '1111' && s.said.speed === '62' && s.said.gear === '3', 'driving');
        for (const q of [{ gear: 'R' }, { gear: 'N' }, { gear: 'D3', speed: 90, speedNow: 90, moving: true, still: false, modeName: 'COMFORT' }]) { s.update(Object.assign({}, V0, q), MEDIA, OFF); await sleep(25); assert.strictEqual(hers(), '1111', 'she stays: ' + JSON.stringify(q)); }
        for (const q of [{ gear: '' }, { fresh: false }, { warning: true }, { gear: 'D3', speed: null, speedNow: null, moving: true, still: false }, { gear: 'D3', speed: 90, moving: true, still: false, warning: true }]) { s.update(V0, MEDIA, OFF); await sleep(60); assert.strictEqual(hers(), '1111', 'back in P'); s.update(Object.assign({}, V0, q), MEDIA, OFF); await sleep(25); assert.strictEqual(hers(), '0000', JSON.stringify(q)); }
        s.update(V0, MEDIA, OFF); assert.deepStrictEqual(turned, []); for (const pg of ALL) { s.next(); await sleep(450); assert.strictEqual(s.page, pg); assert.strictEqual(hers(), pg === 'empty' ? '1111' : '0100', 'her face on every page'); assert.strictEqual(uni('ghost', 'u_at').split(/[ ,]+/)[1], pg === 'nav' ? '1' : '0'); }
        s.update(Object.assign({}, V0, { speed: null, speedNow: null, speedUnit: 'mph', gear: '', oil: null, oilC: null, fuel: null, tempUnit: '\u00b0F' }), MEDIA, OFF); await sleep(60); assert.deepStrictEqual(['speed', 'gear', 'unit', 'o0', 'o2', 's8'].map((k) => s.said[k]), ['--', '-', 'mph', '160', '260', '200']); assert.deepStrictEqual([uni('oil', 'u_fill'), uni('fuel', 'u_fill')], ['-1', '-1']); s.update(V0, MEDIA, OFF); await sleep(60);
        // no name of hers or of the app's on the display
        assert.ok(!Object.keys(s.said).some((k) => /anya|bcs|cluster/i.test(String(s.said[k]))) && !/'[^']*(ANYA|BCS GIRL|BCS CLUSTER|CLUSTER)[^']*'/.test(src), 'no name'); assert.deepStrictEqual([T.THEMES[th].name, HD.D[th].name], ['PINK RACER ANYA', 'PINK RACER ANYA'], 'the owner\'s name for it, in the app alone');
        // the shutdown: the gauges first, she stays, over the dark, with the light round her, then both go; the speed signal may go before it is over; out of P it ends at once
        const out_ = async (pg) => { await until(() => s.L.end.vis && s.layerState.get(s.L.end.ref) === 'shown', 3000, 'made ready'); const n = sent('chr').length, z = (k) => f.layers.get(s.L[k].ref).z; assert.ok(z('character') > z('outline') && z('outline') > z('end'), 'over the dark'); s.show(false, false, true); assert.ok(s.shutting); await sleep(300); s.update(Object.assign({}, V0, { fresh: false, still: false }), MEDIA, OFF); await sleep(850); const v = (k) => f.layers.get(s.L[k].ref).visible; assert.ok(s.shutting && v('character') && v('outline') && last('chr')[0] === 1 && /ss\(0\.0, 1\.0\)/.test(f.layers.get(s.L.end.ref).fs), pg + ': the car goes to sleep: it plays on, the gauges gone, she is there: ' + last('chr')); await until(() => s.state === 'ready', 3000, 'off'); const c = sent('chr').slice(n).map((q) => q[0]), i = Math.max(0, c.indexOf(1)); c.slice(i).reduce((a, x) => { assert.ok(x <= a + 1e-6 && a - x < 0.12, 'one even fade'); return x; }, 1); await sleep(60); assert.ok(!v('character') && !v('outline')); };
        await out_('empty');
        // the same from another page: she comes at the start and goes as the page opens, and is there for the shutdown
        s.page = 'trip'; s.update(V0, MEDIA, OFF); s.show(true); await until(() => s.state === 'start', 9000, 'start'); await sleep(2430); assert.ok(f.layers.get(s.L.character.ref).visible && last('chr')[0] > 0.95, 'at the start on the trip page too'); await until(() => s.state === 'shown', 9000, 'shown'); await sleep(60); assert.strictEqual(hers(), '0100'); await out_('trip'); s.page = 'empty';
        s.update(V0, MEDIA, OFF); s.show(true); await until(() => s.state === 'shown', 9000, 'and back'); await until(() => s.L.end.vis && s.layerState.get(s.L.end.ref) === 'shown', 3000, 'made ready'); s.show(false, false, true); await sleep(200); s.update(Object.assign({}, V0, { gear: 'D1' }), MEDIA, OFF); assert.strictEqual(s.state, 'ready', 'out of P: BMW\'s own at once');
        s.update(V0, MEDIA, OFF); s.show(true); await until(() => s.state === 'start', 9000, 'start'); await sleep(500); s.speed(3, 3.1); assert.strictEqual(s.state, 'intro', 'driving off in the start: the gauges at once'); await sleep(30); assert.strictEqual(hers(), '1111'); await sleep(900); assert.strictEqual(last('chr')[0], 1, 'and she is there with them'); s.show(false, true); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => !l.visible), 'all off at once'); s.close(); f.close();
        // her file broken, or the renderer will not draw her: the gauges without a figure, never another one
        { const said = []; assert.strictEqual(C.load({ info() {}, warn: (m) => said.push(m) }, './no_such_file'), null); assert.ok(said.length === 1); }
        { const f2 = await fake.start(S('ao'), { refuse: (q) => q.op === 'part' && 'no' }), q = make(S('ao'), { theme: th, page: 'empty', pages: ['empty'], dataDir: '', log: { info() {}, warn() {} } }); q.update(V0, MEDIA, OFF); q.show(true); await until(() => q.state === 'shown', 14000, 'without her'); assert.strictEqual(q.said.speed, '0'); q.close(); f2.close(); }
        { const B = require(path.join(A, 'art_anya')), j = JSON.parse(cp.execFileSync('node', [path.join(ROOT, 'tools', 'mroad_bake.js'), th], { maxBuffer: 1 << 28 })); assert.deepStrictEqual([B.w, B.h, B.at], [j.aw, j.ah, j.at], 'run tools/mroad_bake.py ' + th); }
        console.log('ok   ANYA: the owner\'s picture in its own colours, a breath of 10 px through the whole upper body, hair and head, no jump, nothing pulled; his controller\'s numbers; her face on every page; start and shutdown as ordered; moving in P and driving, hopping while the revs climb, fireflies as they fall, gone for no gear, no speed, a warning; no name, BMW\'s lamps free throughout; ' + shot + ' of 16 MB, her texture ' + tex);
    }
    // a figure's file: a wrong one never half used
    {
        const zlib = require('zlib'), C = require(path.join(A, 'character')), st = require(path.join(A, 'character_anya')), copy = () => JSON.parse(JSON.stringify(st.json)), px = zlib.inflateSync(Buffer.from(st.px, 'base64'));
        const c = C.check(copy()), g = C.geometry(c), nv = g.positions.length / 3; assert.strictEqual(nv, c.points); assert.ok(g.normals.length === nv * 3 && g.texcoords.length === nv * 2 && g.colors.length === nv * 4 && g.indices.every((x) => x < nv) && [].concat(g.positions, g.normals, g.texcoords, g.colors).every(isFinite) && g.texcoords.every((x) => x >= 0 && x <= 1));
        assert.ok(px.length === c.atlas.w * c.atlas.h && px.length <= C.LIMIT.bytes, 'the texture: ' + px.length);
        const bad = (why, fn) => { const j = copy(); fn(j); assert.throws(() => C.check(j), why); };
        bad(/still/, (j) => { delete j.still; }); bad(/rights/, (j) => { delete j.rights; }); bad(/rights/, (j) => { j.rights.licence = ' '; }); bad(/format/, (j) => { j.version = 2; }); bad(/place/, (j) => { j.place[0] = 100; }); bad(/twice/, (j) => { j.layers[1].name = j.layers[0].name; }); bad(/no such bone/, (j) => { j.layers[0].bone = 'tail'; });
        bad(/show/, (j) => { j.layers[0].show = [1, 2]; }); bad(/atlas/, (j) => { j.atlas.w = 4096; }); bad(/its place in the atlas/, (j) => { j.layers[0].atlas[0] = 2000; }); bad(/layers/, (j) => { while (j.layers.length < 21) j.layers.push(j.layers[0]); }); bad(/a number/, (j) => { j.bones[0].anchor = [null, 0]; });
        // nothing of the two themes taken out in 1.23.0 is in the app any more
        ['overdrive', 'bcs_girl', 'art_overdrive', 'art_bcs_girl', 'character_standin'].forEach((q) => assert.ok(!fs.existsSync(path.join(A, q + '.js')), q)); fs.readdirSync(A).filter((q) => /\.js$/.test(q)).forEach((q) => assert.ok(!/require\('\.\/(overdrive|bcs_girl|character_standin)'\)/.test(fs.readFileSync(path.join(A, q), 'utf8')), q));
        console.log('ok   a figure\'s file: a wrong one refused whole, ' + (px.length >> 10) + ' KB; OVERDRIVE and BCS GIRL gone whole');
    }
    /* ---------- both M themes: the driving mode, the car's doors and seats, BMW's writing under the car covered ---------- */
    {
        assert.deepStrictEqual([1, 2, 4, 7, 9, 10, 0, 99, 'SPORT_PLUS', 'COMFORT', 'ECO_PRO_INDIVIDUAL', 'x', null].map(D.modeNameOf), ['SPORT', 'SPORT PLUS', 'COMFORT', 'ECO PRO', 'ECO PRO IND', 'ADAPTIVE', '', '', 'SPORT PLUS', 'COMFORT', 'ECO PRO IND', '', '']);
        const Z = 'TUER_GESCHLOSSEN', shut = { statusDoorSwitchDRD: 0, statusDoorSwitchPSD: Z, statusDoorSwitchDRDR: 0, statusDoorSwitchPSDR: 0 };
        assert.deepStrictEqual([undefined, {}, shut, Object.assign({}, shut, { statusDoorSwitchDRD: 1 }), Object.assign({}, shut, { statusDoorSwitchPSDR: 'TUER_OFFEN', statusTailgate: 'OPEN', statusEngineHood: 'NOT_OPENED', statusHoodWindow: 'OPEN' })].map(D.doorsOf), [null, null, [0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 1]]);
        { const c = new D.CarData({}), u = { speed: 'kmh', temp: 'c', power: 'ps' }; assert.strictEqual(c.now(u).doors, null, 'nothing heard: not said to be shut'); assert.strictEqual(c.now(u).belts, null); c.doors = [1, 0, 1, 0, 0, 1]; assert.deepStrictEqual([c.now(u).doors, c.now(Object.assign({ lhd: true }, u)).doors], [[1, 0, 1, 0, 0, 1], [0, 1, 0, 1, 0, 1]], 'the driver on the right, or on the left'); }
        for (const th of ALL.filter((q) => ['pocket_racer', 'black_unit_01', 'id7_m'].indexOf(q) < 0)) {        // (POCKET RACER has no small car: BMW's own line with its doors stays under its screen; BLACK UNIT 01's middle is its name: below, on its own)
            const f = await fake.start(S('dr')), s = make(S('dr'), { theme: th, page: 'trip', pages: M.pagesFor(M.clean(() => undefined)), redline: 8750, shift: 8450, start: () => false }), uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v.split(/[ ,]+/).join(), W = Object.assign({}, VAL, { modeName: 'SPORT PLUS', doors: [0, 0, 0, 0, 0, 0] });
            s.update(W, MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, th); await sleep(60);
            assert.ok(Object.keys(s.L).length <= 64, th + ': ' + Object.keys(s.L).length + ' layers of 64'); assert.strictEqual(s.said.b_mode, 'SPORT PLUS'); const at = () => { const l = f.layers.get(s.L.car.ref); return [l.x, l.y, l.w, l.h]; }, foot = at(), off = () => { const q = at(); assert.ok(q[0] >= 760 || q[1] + q[3] <= 648, th + ' the car off BMW\'s lamps: ' + q); assert.ok(q[0] + q[2] <= 1377 && q[1] + q[3] <= 720); }; off(); assert.ok(s._on('car') && foot[2] < 150); assert.strictEqual(uni('car', 'u_belt'), '-1,-1,-1,-1', 'no belt signal: no colour');
            s.update(Object.assign({}, W, { doors: [1, 0, 0, 0, 0, 0] }), MEDIA, NAV); await sleep(40); off(); assert.deepStrictEqual([at(), uni('car', 'u_door'), s.said.b_mode, s.L.car_say], [foot, '1,0,0,0', 'Door Opened', undefined], 'the small car stays where it is');
            { const l = f.layers.get(s.L.b_mode.ref), g = s.L.b_mode; assert.ok(l.x >= 762, 'on the tiles, away from BMW\'s airbag lamp'); ['Door Opened', 'Bonnet Opened', 'Boot Opened'].forEach((t) => { assert.ok(g.font.measure(t, g.size).width * 1.05 <= 330, t + ' fits'); assert.ok(t.replace(' ', '').length <= g.n); }); }
            for (const [q, t] of [[[0, 0, 0, 0, 1, 0], 'Bonnet'], [[0, 0, 0, 0, 0, 1], 'Boot'], [[0, 0, 0, 1, 0, 1], 'Door']]) { s.update(Object.assign({}, W, { doors: q }), MEDIA, NAV); await sleep(20); assert.deepStrictEqual([s.said.b_mode.replace(' Opened', ''), uni('car', 'u_door'), uni('car', 'u_lid')], [t, q.slice(0, 4).join(), q.slice(4).join()]); }
            s.update(Object.assign({}, W, { doors: null, modeName: '' }), MEDIA, NAV); await sleep(40); assert.ok(!s._on('b_mode')); assert.deepStrictEqual([uni('car', 'u_door'), at()], ['0,0,0,0', foot], 'and shut again');
            { const fs_ = f.layers.get(s.L.ground.ref).fs; assert.ok(/span[(]p[.]x, 700[.]0, ?1378[.]0[)]/.test(fs_) && /a [*]= 1[.]0 - span[(]p[.]x, 505[.]0, 700[.]0[)] [*] step[(]656[.]0, p[.]y[)]/.test(fs_), 'BMW\'s belt and airbag lamps: not covered by the ground either'); }
            s.close(); f.close();
        }
        console.log('ok   the driving mode on the tiles, doors and seats on the car, open doors red, said on the tiles; the airbag lamp\'s place free');
    }
    const VAL0 = VAL;
    /* the shutdown animation: when asked for, standing; the car moves or the speed is lost: at once; over nothing the ground leaves to BMW */
    for (const th of ALL) {
        const VAL = th === 'anya' ? Object.assign({}, VAL0, { gear: 'P', speed: 0, speedNow: 0, moving: false }) : VAL0, STOP = require(path.join(A, 'stop')), END = STOP.endOf(th) * 1000, f = await fake.start(S('sd')), s = make(S('sd'), { theme: th, page: 'nav', end: true }), l = () => { const q = f.layers.get(s.L.end.ref); return [q.x, q.y, q.w, q.h].join(); }, small = [STOP.SMALL.x, STOP.SMALL.y, STOP.SMALL.w, STOP.SMALL.h].join(), go = async (st, ms) => until(() => s.state === st, ms || 9000, th + ' ' + st);
        const vals = () => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.end.ref).map((e) => Number(e.m.v)), ready = async () => { await go('shown'); await until(() => s.layerState.get(s.L.end.ref) === 'shown', 2000, 'made ready'); };
        s.update(VAL, MEDIA, NAV); s.show(true); await go('shown'); assert.ok(VAL.moving || s._on('end'), 'made ready before the start, standing'); await ready(); assert.strictEqual(l(), small);
        let t0 = Date.now(); s.show(false, false, true); assert.ok(s.state === 'closing' && s.shutting); await sleep(60); assert.strictEqual(l(), '0,0,1920,720'); await go('ready', 2500); { const ms = Date.now() - t0; assert.ok(ms > END - 50 && ms < END + 200, ms + ' ms'); }
        { const v = vals().slice(-95); assert.ok(v.length > 60 && Math.max.apply(null, v) >= END / 1000 - 0.01, 'smooth, to its end: ' + v.length); } await sleep(40); assert.ok(l() === small && Array.from(f.layers.values()).every((q) => !q.visible)); assert.strictEqual(vals().slice(-1)[0], 0);
        s.show(true); await ready(); s.show(false, false, true); await sleep(400); s.update(Object.assign({}, VAL, { moving: true, speed: 9, gear: 'D1' }), MEDIA, NAV); assert.strictEqual(s.state, 'ready', 'the car moves: BMW\'s own at once');
        s.update(VAL, MEDIA, NAV); s.show(true); await ready(); s.show(false, false, true); await sleep(300); s.show(false, true); assert.strictEqual(s.state, 'ready', 'the speed lost: at once'); await sleep(450);
        s.show(true); await ready(); { const seen = []; s.on('state', (x) => seen.push(x)); s.show(false, false, true); await sleep(300); s.show(true); await until(() => seen.indexOf('shown') > 0, 9000, 'wanted again: closed first, then open'); assert.ok(seen.indexOf('ready') > 0); } s.show(false); assert.ok(!s.shutting, 'another reason: the short way'); await go('ready', 700);
        const src = STOP.FS[th](); assert.ok((th === 'anya' ? /open = cover[(]p, 1[.]0, u_sign[)] [*] gearFree[(]p[)]; a [*]= open/ : /u_end < 1[.]595 [?] gearFree[(]p[)] : max[(]cover[(]p, 1[.]0, 0[.]0[)], rim[(]p[)][)]/).test(src) && /span[(]p[.]x, 505[.]0, 700[.]0[)]/.test(src), 'BMW\'s lamps free once it has ended'); assert.ok(Object.keys(s.L).length <= 64); s.close(); f.close();
    }
    // the sign's lower edge in the lamps' opening: closed while an animation plays, never while the gauges are up; ID7 M's ground is M SPORT's
    { const MS = require(path.join(A, 'msport')), g = MS.GROUND; assert.ok(/rim[(]p[)] [*] up [*] [(]1[.]0 - smoothstep[(]0[.]6, 1[.]0, u_rev[)][)]/.test(g) && /step[(]654[.]0, p[.]y[)] [*] step[(]p[.]y, 664[.]5[)]/.test(g), 'the rim'); ALL.forEach((th) => { const f0 = fs.readFileSync(path.join(A, { msport: 'msport', mroad: 'mroad', black_unit_01: 'black_unit_01', pocket_racer: 'pocket', anya: 'anya', id7_m: 'id7_m' }[th] + '.js'), 'utf8'); assert.ok(th === 'msport' || /MS[.]GROUND/.test(f0), th); }); }
    console.log('ok   the shutdown animation: 1.6 s, standing only, moving or no speed ends it at once, BMW\'s lamps free after it');
    /* the belts, live: found in the catalogue by their type, only read, only while the page is open */
    {
        const { BeltsLive, choose } = require(path.join(A, 'belts_live')), EN = { type: 'enum', items: { OPEN: 0, CLOSED: 1 }, enumWidth: 1 }, db = { datatypes: { 'x.DASSTypes.StatusBeltContactSeatOccupying': EN, 'x.Wrap': { type: 'struct', members: [{ name: 'driver', dataRef: 'x.DASSTypes.StatusBeltContactSeatOccupying' }, { name: 'n', dataRef: 'UInt8' }] }, 'x.Loop': { type: 'struct', members: [{ name: 'me', dataRef: 'x.Loop' }] } },
            instanceIDs: { 'de.bmw.a.Hidden': { 1: 1 }, 'de.bmw.a.Loop': { 1: 1 }, 'de.bmw.a.Refuses': { 1: 1 } }, interfaces: { 'de.bmw.a.Hidden': { name: 'Hidden', serviceId: 5, version: { major: 1, minor: 0 }, methods: { doIt: { methodId: 1 } }, fields: { statusThing: { dataRef: 'x.Wrap', getter: { id: 1 }, notifier: { id: 32769, eventgroups: [1] } }, other: { dataRef: 'UInt8', getter: { id: 2 } } } }, 'de.bmw.a.Loop': { name: 'Loop', serviceId: 6, version: {}, fields: { x: { dataRef: 'x.Loop', getter: { id: 1 } } } }, 'de.bmw.a.Refuses': { name: 'Refuses', serviceId: 7, version: {}, fields: { statusBuckle: { dataRef: 'UInt8', getter: { id: 1 } } } }, 'de.bmw.a.NoInstance': { fields: { belt: { dataRef: 'UInt8', getter: { id: 1 } } } } } };
        const c = choose(JSON.parse(JSON.stringify(db))); assert.deepStrictEqual(c.map((q) => [q.iface, q.fields]), [['de.bmw.a.Hidden', ['statusThing']], ['de.bmw.a.Refuses', ['statusBuckle']]]); assert.deepStrictEqual(c[0].cfg.methods, {}); assert.strictEqual(c[0].cfg.fields.statusThing.schema.e[0].t, 'Enum');
        assert.deepStrictEqual(choose({ datatypes: {}, instanceIDs: { E: { 1: 1 } }, interfaces: { E: { fields: { statusChargeAirPressure: { dataRef: 'UInt16', getter: { id: 1 } }, speed: { dataRef: 'UInt8', getter: { id: 2 } } } } } }, require(path.join(A, 'belts_live')).BOOST).map((q) => q.fields), [['statusChargeAirPressure']]);
        fs.writeFileSync(S('cat.json'), JSON.stringify(db)); let on = null, asked = 0, shut = 0, val = { driver: 'OPEN', n: 1 };
        const someip = { buildProxy: async (cfg) => { if (cfg.serviceId === 7) throw new Error('not allowed'); return { init: async () => {}, isAvailable: () => true, subscribe: (o) => { on = o.onReceive; return Promise.resolve(); }, getValue: async () => { asked++; return val; }, shutdown: () => { shut++; } }; } };
        const b = new BeltsLive({ log: QUIET, someip: someip, file: S('cat.json') }); b.start(); await until(() => b.rows.some((r) => r.text), 3000, 'a value'); val = { driver: 'CLOSED', n: 1 }; on(val);
        const l = b.lines(); assert.ok(/1 x, before: .*driver=OPEN/.test(l[1]) && /driver=CLOSED/.test(l[1]) && l.some((q) => /Refuses[.]statusBuckle:  refused: not allowed/.test(q)), l.join('\n')); b.stop(); assert.strictEqual(shut, 1); const n = asked; on({ driver: 'OPEN' }); await sleep(1200); assert.ok(asked === n && !b.lines().some((q) => /2 x/.test(q)), 'the page closed: nothing asked');
        { const l = choose({ datatypes: { 'x.S': { type: 'struct', members: [{ name: 'statusBrakePedal', dataRef: 'x.E' }] }, 'x.E': { type: 'enum', items: { A: 0 }, enumWidth: 1 } }, instanceIDs: { 'de.bmw.a.B': { 1: 1 }, 'de.bmw.a.C': { 1: 1 } }, interfaces: { 'de.bmw.a.B': { name: 'B', serviceId: 7, version: { major: 1, minor: 0 }, fields: { one: { dataRef: 'x.S', getter: { id: 1 } } } }, 'de.bmw.a.C': { name: 'C', serviceId: 8, version: { major: 1, minor: 0 }, fields: { two: { dataRef: 'x.E', getter: { id: 1 } } } } } }, require(path.join(A, 'belts_live')).BRAKE); assert.deepStrictEqual(l.map((q) => [q.iface, q.fields.join()]), [['de.bmw.a.B', 'one']], 'the finder: brakes and pedals, however deep'); }
        const g = new BeltsLive({ log: QUIET, someip: someip, file: S('none.json') }); g.start(); await sleep(60); assert.ok(/cannot be read: ENOENT/.test(g.lines()[0])); g.stop();
        assert.ok(!/setValue|callMethod/.test(fs.readFileSync(path.join(A, 'belts_live.js'), 'utf8')), 'nothing is sent');
    }
    console.log('ok   the belts live: found by their type, read only, what changes first, closed with the page');
    /* the album: before the start, never during it; whole over the facet, its time on it */
    {
        const pic = (id) => ({ id: id, px: Buffer.alloc(ART.w * ART.h * 4, 90) }), big = (e) => e.px && e.px.length >= ART.w * ART.h * 4;
        const f = await fake.start(S('al')), s = make(S('al'), { pages: ['media', 'g'], page: 'media' }), V1 = Object.assign({}, VAL), m = (id) => Object.assign({}, MEDIA, { art: pic(id) });
        s.update(V1, m('a'), NAV); await until(() => s.state === 'ready', 5000, 'ready'); s.update(V1, m('a'), NAV); await sleep(60);
        assert.ok(f.log.some(big), 'the album is there before the start'); const n = f.log.length;
        s.show(true); await until(() => s.state === 'intro', 5000, 'the start'); s.update(V1, m('b'), NAV); await sleep(300); assert.strictEqual(s.state, 'intro');
        assert.ok(!f.log.slice(n).some(big), 'a new album waits for the start to be over');
        await until(() => s.state === 'shown', 5000, 'shown'); s.update(V1, m('b'), NAV); await sleep(60); assert.strictEqual(f.log.slice(n).filter(big).length, 1, 'then it comes');
        const l = f.layers.get(s.L.m_art.ref); assert.ok(l.w > 740 && l.h > 400, 'over the whole facet'); assert.deepStrictEqual([s.said.m_pos, s.said.m_dur, s.said.m_title, s.said.head], ['0:05', '1:00', 'Song', '']);
        // driving: no sweep, soon there
        s.show(false, true); s.update(Object.assign({}, V1, { moving: true, speed: 80, gear: 'D4' }), m('b'), NAV); await sleep(450); const t = Date.now(); s.show(true); await until(() => s.state === 'shown', 3000, 'while driving'); assert.ok(Date.now() - t < 1500, 'quick: ' + (Date.now() - t));
        s.close(); f.close();
        // M Road: the whole width, behind all, seen 30 %; it fades in once the page stands, and nothing big goes over while the page moves
        { const f2 = await fake.start(S('al2')), q = make(S('al2'), { theme: 'mroad', pages: ['g', 'media'], page: 'g' }), R = require(path.join(A, 'mroad'));
            q.update(V1, m('a'), NAV); q.show(true); await until(() => q.state === 'shown', 9000, 'M Road'); await until(() => !q.waiting.length, 5000, 'the pictures of the other pages, by themselves'); const k = f2.log.length, t1 = Date.now(); q.next(); const step = setInterval(() => q.update(V1, m('a'), NAV), 50);
            await until(() => f2.log.slice(k).some(big), 2000, 'the album comes'); assert.ok(Date.now() - t1 >= 380, 'after the page: ' + (Date.now() - t1)); await until(() => q.V.art.is && q.V.art.is[0] === 1, 1500, 'and fades in');
            const l2 = f2.layers.get(q.L.m_art.ref); { const w = R.fit(R.ALBUM_AT, R.groupOf('m_art')); assert.deepStrictEqual([l2.x, l2.y, l2.w, l2.h], [w.x, w.y, w.w, w.h], 'in the middle panel'); assert.ok(!/0[.]3\) \* k/.test(l2.fs)); } assert.ok(l2.x > 540 && l2.x + l2.w < 1520 && l2.y + l2.h <= R.LAMPS.y && Object.keys(q.L).every((n) => !/^m_/.test(n) || n === 'm_art' || f2.layers.get(q.L[n].ref).z > l2.z), 'its writing over it');
            const k2 = f2.log.length; clearInterval(step); q.update(V1, m('b'), NAV); await sleep(260); assert.strictEqual(f2.log.slice(k2).filter(big).length, 1, 'the next song\'s, after the last has gone'); await until(() => q.V.art.is[0] === 1, 1500, 'and it is there');
            q.next(); await sleep(450); assert.strictEqual(q.V.art.is[0], 0, 'gone with its page'); q.close(); f2.close(); }
        // BCS TUBE's: its title, time and picture, from its service's files; the car's own source playing: that one, while BCS TUBE is paused
        {
            const N = require(path.join(A, 'tube_now')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tube-')), id = 'NOWVIDEO001', put = (o) => fs.writeFileSync(path.join(dir, 'cluster.json'), JSON.stringify(Object.assign({ id: id, title: 'Song', channel: 'Channel', state: 'playing', pos: 60000, dur: 200000, at: N.monoMs(), pic: id }, o)));
            const q = new N.TubeNow(dir), read = async () => { q.readAt = 0; q.poll(); await until(() => !q.busy, 3000, 'read'); }, ART = require(path.join(A, 'scene')).ART;
            await read(); assert.strictEqual(q.page(false), null, 'nothing plays there');
            fs.writeFileSync(path.join(dir, 'cluster-' + id + '.rgb'), Buffer.alloc(ART.w * ART.h * 3, 9)); put({}); await read();
            const p = q.page(true); assert.deepStrictEqual([p.title, p.artist, p.pos, p.dur, p.art.id, p.art.px.length], ['Song', 'Channel', 60, 200, 'tube:' + id, ART.w * ART.h * 4]); assert.deepStrictEqual(Array.from(p.art.px.slice(0, 5)), [9, 9, 9, 255, 9]);
            const kept = p.art; await read(); assert.strictEqual(q.page(false).art, kept, 'the picture once a video');
            put({ state: 'paused' }); await read(); assert.strictEqual(q.page(true), null); assert.ok(q.page(false));
            fs.unlinkSync(path.join(dir, 'cluster.json')); await read(); assert.ok(q.page(false) === null && q.art === null, 'stopped: gone');
            const F = new (require(path.join(A, 'feeds')).MediaFeed)({}, QUIET, dir); F.tube.all[1] = new N.TubeNow(dir); put({}); F.active(true); F.now(); await until(() => !F.tube.busy, 3000, 'read'); const m = F.now(); assert.deepStrictEqual([m.title, m.art && m.art.id, F.wantCar], ['Song', 'tube:' + id, false], 'the album page has it'); F.active(false); assert.strictEqual(F.now().title, ''); if (F.tracker.stop) F.tracker.stop();
        }
        console.log('ok   the album: before or after the start, whole over the facet, title and time on it');
    }
    for (const targets of ['map:1088x480,panel:1920x720,hud:800x480', 'map:1088x480,panel:1920x720,hud:480x240']) {
        const f = await fake.start(S('h'), { hudTargets: targets }), w = Number(/hud:(\d+)/.exec(targets)[1]), s = new HudScene({ theme: 'msport', redline: 7000, shift: 6700, socket: S('h'), log: QUIET });
        s.update(VAL); s.show(true);
        await until(() => s.state === 'shown', 4000, 'the HUD ' + targets);
        const L = Array.from(f.hudLayers.values());
        assert.ok(L.length <= 10 && L.every((l) => l.x >= 0 && l.x + l.w <= w && l.target === 'hud'), 'inside the HUD');
        assert.ok(!f.log.some((e) => e.m && e.m.op === 'layer'), 'nothing on the cluster');
        await sleep(1500);
        const t0 = f.now(); await sleep(3200); const bytes = f.hudLog.filter((e) => e.t >= t0).reduce((a, e) => a + (e.m ? JSON.stringify(e.m).length : e.px.length), 0) / 3.2;
        assert.ok(bytes < 2048, 'idle: ' + Math.round(bytes)); assert.ok(f.hudLog.some((e) => e.t >= t0 && e.m && e.m.op === 'animate' && e.m.keys.indexOf(HOLD_MS + ':1') > 0), 'the dead man\'s hold');
        s.show(false, true); await sleep(60); assert.ok(L.every((l) => !l.visible), 'off at once');
        s.show(true); await until(() => s.state === 'shown', 2000, 'and again'); s.show(false); await until(() => s.state === 'ready', 2000, 'closed');
        s.close(); f.close();
    }
    /* ---------- both M themes: the shift lights and the BC button's new pages ---------- */
    assert.deepStrictEqual(M.pagesFor(M.clean(() => undefined)), ['trip', 'nav', 'media', 'g', 'power', 'temps', 'tyres', 'empty']); assert.deepStrictEqual(M.pagesFor(M.clean((k) => ({ page_power: false, page_empty: false })[k])), ['trip', 'nav', 'media', 'g', 'temps', 'tyres']);
    { const c = new D.CarData({}), u = { speed: 'kmh', temp: 'c', power: 'kw' }; const n0 = c.now(u); assert.deepStrictEqual([n0.powerPeak, n0.nmPeak], [null, null]); const t0 = Date.now(); c.rpm = 5000; c.rpmAt = t0; c.nm = 400; c.nmAt = t0; c.now(u); c.nm = 100; const n1 = c.now(u); assert.deepStrictEqual([n1.powerPeak, n1.nmPeak, n1.nm], [209, 400, 100], 'the highest of this drive'); }
    for (const th of ALL.filter((q) => ['pocket_racer', 'id7_m'].indexOf(q) < 0)) {        // (their own pages: below)
        const f = await fake.start(S('sl')), s = make(S('sl'), { theme: th, page: 'g', pages: ['g', 'power', 'temps', 'empty'] }), uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v, V = Object.assign({}, VAL, { rpm: 750, power: 288, nm: 465, powerPeak: 356, nmPeak: 512, outside: '-4.5' });
        s.update(V, MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, th); await sleep(40);
        const fl = () => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.flash.ref).map((e) => Number(e.m.v));
        {
        const l = f.layers.get(s.L.shift.ref);
        assert.deepStrictEqual([Number(uni('shift', 'u_from')), Number(uni('shift', 'u_to'))], [0.624, 0.838], '5000 to 6700 of 8000'); assert.ok(f.ops('link').some((m) => m.ref === s.L.shift.ref && m.name === 'u_rpm' && m.value === s.V.rpm.ref));
        (th === 'black_unit_01' ? [] : [l.x, l.x + l.w]).forEach((x) => { const u = Math.abs(x - 960); /* (its lights are a ring on the dial's rim: the box's corners are empty) */ assert.ok(l.y >= (u < 650 ? 68 * Math.pow(u / 650, 3) : 68 + (u - 650) * 0.53), th + ': clear of the hood'); });
        s.rpm(6000); await sleep(250); const n = fl().length; assert.ok(!s.flasher, 'no flashing before the shift point');
        s.rpm(6800); await sleep(700); const q = fl().slice(n); assert.ok(q.length >= 5 && q.length <= 9 && q.indexOf(1) >= 0 && q.indexOf(0.06) >= 0, 'it flashes: ' + q); s.rpm(5000); assert.ok(!s.flasher); await sleep(30); assert.strictEqual(fl().slice(-1)[0], 1); { const m = fl().length; await sleep(300); assert.strictEqual(fl().length, m, 'and nothing is sent any more'); }
        }
        const says = () => ['g_now', 'g_lat', 'g_long', 'g_peak'].map((k) => s.said[k]), on = (k) => !!s.L[k] && s._on(k);
        assert.ok(on('g_meter') && !on('l_bars') && on('g_names')); assert.strictEqual(s.said.g_names, 'Total,Side,Ahead,Peak');
        s.next(); await sleep(450); assert.strictEqual(s.page, 'power'); assert.deepStrictEqual(says(), ['288', '465', '356', '512']); assert.ok(on('l_bars') && !on('g_meter')); const road = th !== 'msport', lv = () => (road ? s.V.lv.is.join() : uni('l_bars', 'u_fill').split(/[ ,]+/).join());
        assert.strictEqual(s.said.g_names, road ? 'Power (PS),Torque (Nm),Peak,Peak' : 'Power (PS),Torque (Nm),Peak power,Peak torque'); if (road) { assert.strictEqual(lv(), '0.72,0.775,-1', 'the gauges'); assert.strictEqual(uni('l_bars', 'u_mark').split(/[ ,]+/).join(), '0.89,0.855,-1', 'the highest marked'); assert.ok(f.ops('link').some((m) => m.ref === s.L.l_bars.ref && m.name === 'u_lv' && m.value === s.V.lv.ref)); } else assert.strictEqual(uni('l_bars', 'u_c').split(/[ ,]+/).join(), '0,0,1,1');
        if (road) { const n = f.log.length; s.update(Object.assign({}, V, { power: 144 }), MEDIA, NAV); await sleep(300); const v = f.log.slice(n).filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.lv.ref).length; assert.ok(v >= 6, 'they glide: ' + v); assert.strictEqual(lv(), '0.36,0.775,-1'); await sleep(200); const k = f.log.length; s.update(Object.assign({}, V, { power: 144 }), MEDIA, NAV); await sleep(200); assert.ok(!f.log.slice(k).some((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.lv.ref), 'the same again: nothing sent'); }
        s.update(Object.assign({}, V, { power: null, nm: null, powerPeak: null, nmPeak: null }), MEDIA, NAV); await sleep(40); assert.deepStrictEqual(says(), ['--', '--', '--', '--']); assert.strictEqual(lv(), road ? '-1,-1,-1' : '-1,-1,-1,-1');
        s.next(); await sleep(450); s.update(V, MEDIA, NAV); await sleep(40); assert.strictEqual(s.page, 'temps'); if (road) { assert.deepStrictEqual(says(), ['90', '88', '70', '-4.5']); assert.ok(s.said.g_names.replace(/[ ,]/g, '').length <= 40, 'the names fit their layer'); } else {
            // M SPORT's as the owner's photo: a sign, three figures and a bar each; what the car does not say stays dark
            const u = (n) => uni('l_bars', n).split(/[ ,]+/).map(Number), row = (i) => ['a', 'b', 'c'].map((c) => s.said['t' + i + c]).join(); assert.deepStrictEqual([0, 1, 2, 3].map(row), ['50,90,130', '70,100,130', '50,100,150', '-20,15,50']); assert.deepStrictEqual(u('u_fill'), [0.25, 0.3, 0.4, -1]); assert.deepStrictEqual(u('u_cold'), [0, 0, 0.2, 0]); assert.deepStrictEqual(u('u_hot'), [0.813, 0.833, 0.82, 2]);
            assert.ok(!on('g_names') && !on('g_vals') && !on('pips') && on('t_nums') && on('t_units')); s.update(Object.assign({}, V, { tyreC: 15, tempUnit: '\u00b0F' }), MEDIA, NAV); await sleep(40); assert.strictEqual(u('u_fill')[3], 0.5); assert.deepStrictEqual([0, 1, 2, 3].map(row), ['122,194,266', '158,212,266', '122,212,302', '-4,59,122']); assert.ok(uni('t_nums', 'u_g').split(/[ ,]+/).filter((x, i) => i % 4 === 2 && Number(x)).length === 34, 'every figure fits its layer'); }
        s.next(); await sleep(450); assert.strictEqual(s.page, 'empty'); assert.ok(!['g_meter', 'l_bars', 'g_names', 'g_now', 'pips'].some(on), 'nothing on the empty page'); assert.ok(!s.said.head);
        s.close(); f.close();
    }
    /* ---------- the page tyres of every theme: BCS NAV's car; the pictures of the pages that are not up go over after the start; the gauges off under the shutdown ---------- */
    {
        const mine = fs.readFileSync(path.join(A, 'tyre_car.js'), 'utf8'), nav = fs.readFileSync(path.join(__dirname, '..', '..', 'native', 'bcs-nav-d', 'car.js'), 'utf8'), from = (q) => q.slice(q.indexOf('HALF = 23')); assert.strictEqual(from(mine), from(nav), 'BCS NAV\'s own drawing, but for its size');
        const W = [['2.4', '34\u00b0', false, 1], ['2.4', '35\u00b0', false, 1], ['2.1', '33\u00b0', true, 2], [null, '', false, 0]];
        for (const th of ALL) {
            const f = await fake.start(S('ty')), s = make(S('ty'), { theme: th, page: 'empty', pages: ['empty', 'media', 'tyres'], end: true }), V = Object.assign({}, VAL, { gear: 'P', speed: 0, speedNow: 0, moving: false, rpm: 750, tyres: W, tyreUnit: 'bar', tempUnit: '\u00b0C' }), bytes = () => f.log.filter((e) => e.px).reduce((a, e) => a + e.px.length, 0);
            s.update(V, null, NAV); s.show(true); await until(() => s.state === 'shown', 9000, th); const n0 = bytes(); { const f9 = await fake.start(S('t9')), q9 = make(S('t9'), { theme: th, redline: 8750, shift: 8450, page: 'empty', pages: M.pagesFor(M.clean(() => undefined)), sign: true, start: () => true, end: true }); q9.update(V, null, NAV); await until(() => q9.L && q9.L.end, 3000, 'made'); assert.ok(Object.keys(q9.L).length <= 64, th + ': ' + Object.keys(q9.L).length + ' layers of 64, all pages on'); q9.close(); f9.close(); } if (th !== 'pocket_racer') assert.ok(s.waiting.length > 0, th + ': the other pages\' pictures wait');
            assert.ok(s.page_('tyres') === undefined); await sleep(500); s.update(V, null, NAV); await sleep(60); assert.strictEqual(s.page, 'tyres');
            if (th === 'pocket_racer') { assert.deepStrictEqual([0, 1, 2, 3].map((i) => s.said['ty' + i]), ['2.4', '2.4', '2.1', '--']); assert.strictEqual(s.said.trip, 'TYRE LOW'); assert.ok(!s._on('fuel') && !s._on('range') && !s._on('p_a')); } else {
                assert.deepStrictEqual([0, 1, 2, 3].map((i) => [s.said['typ' + i], s.said['tyt' + i]]), [['2.4', '34\u00b0C'], ['2.4', '35\u00b0C'], ['2.1', '33\u00b0C'], ['--', '']]); const low = f.ops('uniform').filter((m) => m.ref === s.L[s.ty.ty_p].ref && m.name === 'u_warn').slice(-1)[0].v; assert.strictEqual(low.split(/[ ,]+/).join(), '1,1,2,0'); assert.ok(!s.waiting.some((q) => q[0] === 'tyres') && s.ty.sent === '1120', 'the car as the tyres are');
                const n = bytes(); s.update(V, null, NAV); await sleep(40); assert.strictEqual(bytes(), n, 'drawn again only when a tyre changes'); s.update(Object.assign({}, V, { tyres: W.map((q) => ['2.4', '30\u00b0', false, 1]) }), null, NAV); await sleep(40); assert.strictEqual(bytes(), n + 138 * 300 * 4);
                if (s.ty.lent.length) { const at = (k) => { const l = f.layers.get(s.L[k].ref); return [l.x, l.y, l.w, l.h].join(); }, u = (k, n_) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n_).slice(-1)[0].v; assert.notStrictEqual(at('m_times'), s.L.m_times.at.join());
                    s.page_('media'); await sleep(500); s.update(V, MEDIA, NAV); await sleep(60); ['m_times', 'n_text', 'm_pic'].forEach((k) => assert.strictEqual(at(k), s.L[k].at.join(), k + ' back in its place')); assert.strictEqual(u('m_times', 'u_warn').split(/[ ,]+/).join(), '0,0,0,0'); assert.ok(u('m_times', 'u_g').split(/[ ,]+/).some((v) => Number(v) > 0), 'the time played');
                    s.page_('tyres'); await sleep(500); s.update(V, null, NAV); await sleep(60); assert.deepStrictEqual([s.said.typ2, s._on('m_pic')], ['2.1', true]); }
                await until(() => !s.waiting.length, 5000, th + ': the others came by themselves'); assert.ok(bytes() > n0);
            }
            await until(() => s.L.end.vis && s.layerState.get(s.L.end.ref) === 'shown', 3000, 'made ready'); s.show(false, false, true); assert.ok(s.shutting); await sleep(400); assert.ok(f.layers.get(s.L.tach.ref).visible, 'the gauges under it'); await sleep(850); assert.ok(!f.layers.get(s.L.tach.ref).visible && f.layers.get(s.L.end.ref).visible && f.layers.get(s.L.ground.ref).visible, th + ': covered, so off');
            await until(() => s.state === 'ready', 3000, 'gone'); s.show(true); await until(() => s.state === 'shown', 9000, 'and again'); await sleep(40); assert.ok(f.layers.get(s.L.tach.ref).visible); s.close(); f.close();
        }
    }
    console.log('ok   the page tyres as BCS NAV\'s in every theme; loaded first: what the first page needs; the shutdown clears what it covers');
    console.log('ok   shift lights: from 5000 rpm, flashing at the shift point only, clear of the hood; the pages power, temperatures, empty');
    /* ---------- ID7 M ---------- */
    {
        const R = require(path.join(A, 'id7_m')), src = fs.readFileSync(path.join(A, 'id7_m.js'), 'utf8'), TH = 'id7_m', near = (a, b, d) => Math.abs(a - b) <= d;
        // the PC's test values, the owner's picture and BMW's lamps stay on the PC; the emblem stands alone
        assert.ok(!/97751|bench\s*:|13:39'\s*[,)]|ID7-M-Master[.]png['"]/.test(src.replace(/\/\*[^]*?\*\//g, '').replace(/\['(97751|13:39)'/g, '')) && !/oem_|headlamp:|X[34]\s*M|'BCS'/.test(src), 'no fixture in the app'); assert.ok(!fs.readdirSync(A).some((n) => /master|fixture/i.test(n)));
        assert.deepStrictEqual(Object.keys(R.WORDS.zh), Object.keys(R.WORDS.en)); { const F = fonts().idtext, all = JSON.stringify(R.WORDS); Array.from(all).forEach((c) => assert.ok(c === '"' || F.glyphs.has(c.codePointAt(0)), 'a glyph for ' + c)); 'PRNDSM0123456789-/'.split('').forEach((c) => assert.ok(fonts().idbig.glyphs.has(c.charCodeAt(0)), c)); '0123456789-:+/. '.split('').forEach((c) => assert.ok(fonts().idnum.glyphs.has(c.charCodeAt(0)), c)); }
        assert.deepStrictEqual(['zh_CN', 'zh_TW', 'zh', 'en_GB', 'de_DE', '', null].map((l) => R.wordsOf(l) === R.WORDS.zh), [true, true, true, false, false, false, false]);
        // one uniform scale, all of the picture on the panel
        assert.ok(near(R.FIT.k * R.W, 1920 - 2 * R.FIT.x, 1e-6) && R.FIT.k === 1 && R.FIT.x > -40, 'as wide as the panel, in the middle'); [584.8, 474.4, 345, 225.8, 122].forEach((y, i) => assert.ok(near(R.yAt(i / 4), y, 1.6), 'the needle at the mark of ' + 2 * i)); for (let i = 1; i <= 100; i++) assert.ok(R.yAt(i / 100) < R.yAt((i - 1) / 100), 'up is up');
        { const q = [0, 0.25, 0.5, 0.75, 1].map(R.levelAt); q.reduce((a, b) => { assert.ok(b[1] < a[1]); return b; }); assert.deepStrictEqual([null, undefined, NaN].map((v) => R.levelAt(v)[2]), [-1, -1, -1]); assert.deepStrictEqual([R.levelAt(-3), R.levelAt(9)], [q[0], q[4]]); }
        { const B = require(path.join(A, 'art_id7_m')), j = JSON.parse(cp.execFileSync('node', [path.join(ROOT, 'tools', 'mroad_bake.js'), TH], { maxBuffer: 1 << 28 })); assert.deepStrictEqual([B.w, B.h, B.at], [j.aw, j.ah, j.at], 'run tools/mroad_bake.py id7_m'); }
        const V0 = Object.assign({}, VAL, { speed: 0, speedNow: 0, gear: 'P', rpm: 740, clock: '10:20', range: 412, farUnit: 'km', outside: '+21.5', odo: 1234, trip: '88.4', factory: false, use: ['9.8', 'L/100 km', 0.5], fuel: 0.5, doors: [0, 0, 0, 0, 0, 0] }), ALLP = M.pagesFor(M.clean(() => undefined));
        const f = await fake.start(S('i7')), s = make(S('i7'), { theme: TH, page: 'trip', pages: ALLP, sign: true, lang: 'en_GB', end: true }), last = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v.split(/[ ,]+/).map(Number), up = (d) => { s.update(Object.assign({}, V0, d), MEDIA, NAV); return sleep(40); };
        s.update(V0, MEDIA, NAV); s.show(true); await until(() => s.state === 'shown', 9000, 'shown'); await sleep(60); assert.ok(Object.keys(s.L).length <= 64);
        // its start: the M one in black; the M themes' stays the blue one, as it was, and both take the same time
        { const ST = require(path.join(A, 'start')); assert.strictEqual(R.START, ST.DARK); assert.deepStrictEqual([R.START.GAUGES, R.START.END, R.START.H], [ST.GAUGES, ST.END, ST.H]); assert.ok(ST.FS.indexOf('vec3 deep = blue *') > 0 && ST.DARK.FS.indexOf('blue *') < 0 && !/undefined|\$\{/.test(ST.DARK.FS));
            ['msport', 'mroad'].forEach((q) => assert.ok(!require(path.join(A, q)).START, q + ': the blue one')); assert.strictEqual(require('crypto').createHash('sha256').update(ST.FS).digest('hex').slice(0, 16), 'a70d564f69efc042', 'the blue start is not changed (since 1.26.0, the owner: higher, above a black strip)');
            { const E = require(path.join(A, 'stop')), M5 = require(path.join(A, 'msport')); assert.ok(M5.STRIP < M5.GEAR.y); [ST.FS, ST.DARK.FS, E.FS.msport(), E.FS.mroad()].forEach((q) => assert.ok(/above[(]p[)]/.test(q) && /gearFree[(]p[)]/.test(q), 'a black strip at the foot, BMW\'s gear letter alone in it')); } }
        R.NEED.forEach((k) => assert.ok(s.L[k], 'a part it needs: ' + k)); assert.deepStrictEqual(s.broken(), []); s.missing.speed_ = 'no'; assert.deepStrictEqual(s.broken(), ['speed_'], 'no speed drawn: BMW\'s own'); delete s.missing.speed_;
        // no writing of ours on BMW's lamps, its gear window or the foot between them; the ground open at the lamps and the window alone
        Object.keys(s.L).filter((k) => ['ground', 'end', 'start'].indexOf(k) < 0).forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.y + l.h <= R.GEAR.y || l.x >= R.GEAR.x1 || l.x + l.w <= R.LAMPS.x0 || (l.x >= R.LAMPS.x1 && l.x + l.w <= R.GEAR.x0), k + ' on BMW\'s foot: ' + [l.x, l.y, l.w, l.h]); assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.w <= 1920 && l.y + l.h <= 720, k + ' off the panel'); if (/^b_/.test(k) && l.x < 1000) assert.ok(l.x + l.w <= R.SIGN.x - R.SIGN.r + 40 || k === 'b_nums', k); });
        { const g = f.layers.get(s.L.ground.ref).fs; assert.ok(/span\(p[.]x, 505[.]0, 700[.]0\)/.test(g) && /span\(p[.]x, 1377[.]0, 1463[.]0\)/.test(g), 'the lamps and the gear window open'); assert.deepStrictEqual(last('ground', 'u_line'), [1, 1, 1], 'all else at the foot is covered, as in M SPORT (1.30.0)'); }
        { const q = last('b_nums', 'u_g'), r = s.L.b_nums, wide = (R.place('b_nums', { x: r.r[0], y: r.r[1], w: r.r[2], h: r.r[3] }), last('b_nums', 'u_rect')[2]), most = Math.max.apply(null, q.map((v, i) => (i % 4 === 0 && q[i + 2] ? v + (q[i + 2] % 256) * r.size / r.font.lineHeight : 0))); const right = R.FIT.x + (r.r[0] + most / wide * 366) * R.FIT.k; assert.ok(right <= R.SIGN.x - R.SIGN.r + 6, 'the clock clear of BMW\'s speed limit sign: ' + right); }
        // both rails: the one value of the revs; they rise together
        const to = (k) => f.ops('link').filter((m) => m.ref === s.L[k].ref && m.name === 'u_rpm').map((m) => m.value); assert.deepStrictEqual([to('tach'), to('tachR')], [[s.V.rpm.ref], [s.V.rpm.ref]]); s.rpm(5200); await sleep(400); assert.strictEqual(s.V.rpm.is[0], 0.65);
        { const n = f.log.length; s.rpm(6900); await sleep(400); assert.ok(s.flasher && ['tach', 'tachR', 'railL', 'railR'].every((k) => last(k, 'u_shift')[0] === 1), 'past the shift point: brighter'); s.rpm(2000); await sleep(400); assert.ok(['tach', 'tachR', 'railL', 'railR'].every((k) => last(k, 'u_shift')[0] === 0)); assert.ok(!s.flasher, 'under it nothing flashes'); }
        // the values; what no signal is known for is said to be missing
        assert.deepStrictEqual(['gear', 'speed', 'unit', 'b_clock', 'b_range', 'b_far', 'b_temp', 'b_deg', 'x_total', 'x_trip', 'x_avg', 'x_u2', 'x_tl', 'x_what', 'bu', 'cu'].map((k) => s.said[k]), ['P', '0', 'km/h', '10:20', '412', 'km', '+21.5', '\u00b0C', '1234', '88.4', '9.8', 'l/100', 'Total', 'trip start', '--', '\u00b0C']); assert.deepStrictEqual(last('levels', 'u_fill'), [0.3, -1]); assert.strictEqual(last('x_ic', 'u_mark')[0], 0);
        await up({ boost: 0.5, avgSpeed: '42.8', factory: true }); assert.deepStrictEqual([s.said.bu, s.said.x_avg, s.said.x_u2, s.said.x_what, last('levels', 'u_fill')[1], last('x_ic', 'u_mark')[0]], ['bar', '42.8', 'km/h', 'factory', 0.5, 1], 'a car that gives them');
        // signals gone: dashes and dark gauges, never the last reading
        await up({ speed: null, speedNow: null, gear: '', rpm: null, oilC: null, oil: null, coolantC: null, coolant: null, fuel: null, clock: null, range: null, outside: null, odo: null, trip: null, use: null, doors: null }); assert.strictEqual(s.V.rpm.is[0], 0, 'the needles gone at once'); await sleep(400);
        assert.deepStrictEqual(['gear', 'speed', 'cu', 'bu', 'ou', 'x_total', 'x_trip', 'x_avg', 'x_u2'].map((k) => s.said[k]), ['-', '--', '--', '--', '--', '--', '--', '--', '']); assert.deepStrictEqual([last('fuel', 'u_at')[2], last('oil', 'u_at')[2]].concat(last('levels', 'u_fill')), [-1, -1, -1, -1]); assert.strictEqual(s.V.rpm.is[0], 0, 'the needles gone'); assert.ok(['b_nums', 'b_far_', 'b_pump', 'b_temp_', 'b_deg_', 'bars', 'shelf', 'shelf_t'].every((k) => !s._on(k))); assert.deepStrictEqual(last('ground', 'u_line'), [0, 1, 0], 'BMW\'s own clock and range back');
        // what is open
        for (const [d, t] of [[[1, 0, 0, 0, 0, 0], 'Door open'], [[0, 0, 0, 1, 0, 1], 'Door open'], [[0, 0, 0, 0, 1, 0], 'Bonnet open'], [[0, 0, 0, 0, 0, 1], 'Boot open']]) { await up({ doors: d }); assert.ok(s._on('shelf') && s._on('shelf_t')); assert.deepStrictEqual([s.said.b_mode, last('shelf', 'u_door'), last('shelf', 'u_lid')], [t, d.slice(0, 4), d.slice(4)]); }
        await up({}); assert.ok(!s._on('shelf'));
        // the gear, one figure or two: its bars beside it; Fahrenheit and miles
        await up({ gear: 'D4', moving: true, speed: 128, tempUnit: '\u00b0F', farUnit: 'mi', range: 1034 }); assert.ok(last('bars', 'u_at')[0] > 40); assert.deepStrictEqual(['o0', 'o1', 'o2', 'c0', 'c1', 'c2', 'x_u0', 'b_far'].map((k) => s.said[k]), ['122', '212', '302', '158', '212', '266', 'mi', 'mi']);
        // the BC button's pages, all in the right side; the shaders of each
        const S16 = require(path.join(A, 'scene')).FIRST, seen = []; for (let i = 0; i < ALLP.length; i++) {
            const pg = s.page; seen.push(pg); const set = new Set(s._list().filter((k) => ['start', 'end'].indexOf(k) < 0).map((k) => f.layers.get(s.L[k].ref).fs)); assert.ok(set.size <= S16, pg + ': ' + set.size + ' shaders'); Object.keys(s.L).filter((k) => s.L[k].page && s._on(k)).forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.x >= 1405 && l.x + l.w <= 1772, k + ' outside the right side'); });
            await up({ power: 288, nm: 465, powerPeak: 356, nmPeak: 512, gLat: 0.3, gLong: -0.4, gOk: true, peak: 0.9 }); const v = ['g_now', 'g_lat', 'g_long', 'g_peak'].map((k) => s.said[k]);
            if (pg === 'g') assert.deepStrictEqual([v, s.said.r0, s._on('g_meter')], [['0.50', '0.30', '0.40', '0.90'], 'Total', true]); if (pg === 'power') assert.deepStrictEqual([v, s.said.r3], [['288', '465', '356', '512'], 'Peak torque']); if (pg === 'temps') assert.deepStrictEqual(v, ['90', '88', '70', '+21.5']); if (pg === 'media') assert.strictEqual(s.said.m_title, 'Song'); if (pg === 'nav') assert.ok(s.hosted === 'shown' && s._on('mask')); if (pg === 'empty') assert.ok(!Object.keys(s.L).some((k) => s.L[k].page && s._on(k)));
            ['x_lab', 'x_vals', 'x_units'].forEach((k) => { const n = last(k, 'u_g').filter((x, j) => j % 4 === 2 && x).length, want = Object.keys(s.L[k] ? s.G : {}).filter((q) => s.G[q].layer === k).map((q) => String(s.said[q] || '').replace(/ /g, '')).join('').length; assert.strictEqual(n, want, pg + ' ' + k + ': every letter fits its layer'); });
            assert.ok(s.next()); await sleep(480);
        }
        assert.deepStrictEqual([seen, s.page], [ALLP, 'trip']);
        // no signal of the speed: main.js hides at once; here: this instant, no animation
        s.show(false, true); assert.strictEqual(s.state, 'ready'); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => l.canvas || !l.visible)); const by = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 2 : /^etc2/.test(m.format) ? 1 : 8), 0); assert.ok(by <= 8 * 1048576); s.close(); f.close();
        // the scale and the zone as the redline is set; Chinese
        for (const red of [5000, 6500, 7250, 8500]) { const f2 = await fake.start(S('i8')), q = make(S('i8'), { theme: TH, redline: red, shift: red - 300, lang: 'zh_CN' }), n = T.revMax(red) / 1000; q.update(Object.assign({}, V0, { doors: [1, 0, 0, 0, 0, 0] }), MEDIA, NAV); await until(() => q.state === 'ready', 5000, 'ready'); q.show(true); await until(() => q.state === 'shown', 9000, 'shown'); await sleep(60);
            const u = (k, m) => f2.ops('uniform').filter((e) => e.ref === q.L[k].ref && e.name === m).slice(-1)[0].v.split(/[ ,]+/).map(Number); ['railL', 'railR'].forEach((k) => { assert.strictEqual(u(k, 'u_t').filter((v, i) => i % 2 === 0 && v > 0).length, n + 1, 'a mark a thousand'); assert.ok(near(u(k, 'u_red')[0], R.yAt(red / (n * 1000)), 1.6) && u(k, 'u_yel')[0] > u(k, 'u_red')[0]); }); assert.deepStrictEqual(Object.keys(q.G).filter((k) => /^nL/.test(k)).map((k) => q.said[k]), [0, 2, 4, 6, 8].filter((v) => v <= n).map(String)); assert.strictEqual(q.said.b_mode, '车门未关闭'); q.close(); f2.close(); }
        console.log('ok   ID7 M: one scale, both rails one value, dashes and dark gauges for what is not given, doors, pages, words, BMW\'s lamps free, its cluster covered at the foot; the renderer\'s memory: ' + (by / 1048576).toFixed(2) + ' of 16 MB');
    }
    /* ---------- POCKET RACER 1989 ---------- */
    {
        const K = require(path.join(A, 'pocket')), TH = 'pocket_racer', HIDE = { info() {}, warn() {} };
        const V0 = Object.assign({}, VAL, { speed: 0, speedNow: 0, way: '86', range: 342, fuel: 0.86, clock: '21:08', outside: '+28.5', farUnit: 'km', modeName: 'SPORT', mode: 'sport', rpm: 750 }), RUN = Object.assign({}, V0, { moving: true, speed: 100, speedNow: 100, gear: 'M4', rpm: 5000 });
        // what it says, and what it says when the car says nothing
        assert.deepStrictEqual(['SPORT', 'COMFORT', 'SPORT PLUS', 'ECO PRO PLUS', 'ADAPTIVE'].map((m) => K.modeText({ modeName: m })), ['SPORT', 'COMFORT', 'SPORT+', 'ECO PRO+', 'ADAPTIVE']); assert.strictEqual(K.modeText({ modeName: '', mode: null }), '--');
        assert.deepStrictEqual(['+28.0', '-4.5', '-0.4', null].map((v) => K.tempText({ outside: v, tempUnit: '\u00b0C' })), ['+28\u00b0C', '-4\u00b0C', '+0\u00b0C', '--\u00b0C']);
        ['', 'SPORT', 'SPORT PLUS', 'SPORT IND', 'COMFORT', 'COMFORT PLUS', 'COMFORT IND', 'ECO PRO', 'ECO PRO PLUS', 'ECO PRO IND', 'ADAPTIVE'].forEach((m) => { const t = K.modeText({ modeName: m }), F = K.fonts(), f = t.length > 5 ? F.pkslim : F.pkfoot; assert.ok(f.measure(t, f.lineHeight).width <= 232 && Array.from(t).every((c) => f.glyphs.has(c.charCodeAt(0))), 'fits its plate: ' + t); });
        { const F = K.fonts(); [['pkbig', '0123456789-'], ['pkgear', 'PRNDSM0123456789-'], ['pkrange', '0123456789- kmi'], ['pkunit', 'km/hp'], ['pkfoot', 'TRIP0123456789:+-. \u00b0CFkmiPSHW/L'], ['pkrev', '0123456789']].forEach((q) => Array.from(q[1]).forEach((c) => assert.ok(F[q[0]].glyphs.has(c.charCodeAt(0)), q[0] + ' has ' + c))); [0, 88, 188, 399].forEach((v) => assert.ok(F.pkbig.measure(String(v), F.pkbig.lineHeight).width <= 468)); }
        assert.ok(K.pace(0) === 0 && K.pace(300) < 7.6); for (let v = 1; v < 300; v++) assert.ok(K.pace(v) > K.pace(v - 1), 'faster is faster');
        // what the driver must see first
        assert.strictEqual(K.alert(RUN, 'shown'), ''); [[{ doors: [0, 1, 0, 0, 0, 0] }], [{ belts: [2, -1, -1, -1] }], [{ oilC: 131 }], [{ coolantC: 116 }], [{ fresh: false }], [{ speed: null }], [{ warning: true }], [{}, 'parked'], [{}, 'waiting']].forEach((q) => assert.ok(K.alert(Object.assign({}, RUN, q[0]), q[1] || 'shown'), JSON.stringify(q)));
        const f = await fake.start(S('pr')), s = make(S('pr'), { theme: TH, page: 'nav', pages: M.pagesFor(M.clean(() => undefined)), motion: true, sign: true }), of = (v) => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === v.ref).map((e) => String(e.m.v).split(/[ ,]+/).map(Number)), uni = (k, n) => f.ops('uniform').filter((m) => m.ref === s.L[k].ref && m.name === n).slice(-1)[0].v, seen = (k) => !!f.layers.get(s.L[k].ref).visible;
        assert.deepStrictEqual(s.pages, ['empty', 'trip', 'power', 'temps', 'tyres', 'g'], 'no map and no album: not one green');
        s.update(V0); s.show(true); await until(() => s.state === 'shown', 9000, 'POCKET RACER shown'); await sleep(60);
        { const by = f.ops('asset').filter((m) => m.target === 'panel').reduce((a, m) => a + m.w * m.h * (m.format === 'r8' ? 1 : 4), 0); console.log('     (POCKET RACER: ' + f.layers.size + ' layers, pictures and fonts ' + (by / 1048576).toFixed(2) + ' MB)'); assert.ok(by < 2.75 * 1048576 && f.layers.size <= 30); assert.ok(f.ops('asset').filter((m) => m.w > 600).every((m) => m.sampling === 'nearest')); }
        // clear of the hood, of BMW's lamps, its gear window and the parking brake's; every part goes with the dead man's value
        const hood = (x) => { const u = Math.abs(x - 960); return u < 650 ? 68 * Math.pow(u / 650, 3) : u < 710 ? 68 + (u - 650) * 0.53 : 100 + (u - 710) * 0.267; };
        Object.keys(s.L).filter((k) => k !== 'ground' && k !== 'end').forEach((k) => { const l = f.layers.get(s.L[k].ref); assert.ok(l.x >= 0 && l.x + l.w <= 1920 && l.y >= 0 && l.y + l.h <= 720, k + ' ' + [l.x, l.y, l.w, l.h]); const on = [[505, 656, 700, 720], [1377, 653, 1463, 720]].some((z) => l.x < z[2] && l.x + l.w > z[0] && l.y < z[3] && l.y + l.h > z[1]); assert.ok(!on || /float open_\(vec2 w\) \{ return 1\.0 - max/.test(l.fs) && /(sign_|open_)\(a \+/.test(l.fs), k + ' leaves BMW\'s lamps free'); });
        { const z = K.SCREEN.rev; [K.REV.x, 1985].forEach((x) => assert.ok(z.y + K.REV.y0 * z.z >= hood(z.x + x * z.z), 'the revs under the hood')); [[K.SCREEN.left, 48], [K.SCREEN.right, 1996]].forEach((q) => assert.ok(q[0].y + 198 * q[0].z >= hood(q[0].x + q[1] * q[0].z), 'the frames')); } assert.ok(Object.keys(s.L).every((k) => ['u_live', 'u_rev'].every((n) => f.ops('link').some((m) => m.ref === s.L[k].ref && m.name === n))));
        assert.deepStrictEqual(['speed', 'unit', 'gear', 'mode', 'range', 'clock', 'trip', 'temp', 'n0', 'n8'].map((k) => s.said[k]), ['0', 'km/h', 'P', 'SPORT', '342 km', '21:08', 'TRIP  \u00a086 km', '+29\u00b0C', '0', '8']); assert.strictEqual(uni('fuel', 'u_fill'), '6'); assert.strictEqual(uni('tach', 'u_red'), '0.875');
        // its woods: one mesh, few pieces; each piece's corners inside the sheet
        { const g = f.log.filter((e) => e.m && e.m.op === 'mesh' && e.m.ref === s.L.woods.ref); assert.strictEqual(g.length, 1); assert.ok(g[0].m.nv <= 400 && g[0].m.ni <= 600, 'pieces: ' + g[0].m.nv); assert.ok(seen('woods')); }
        // standing: the road stands, no smoke, nothing sent
        { const n = f.log.length; await sleep(700); s.update(V0); await sleep(60); assert.ok(!s.ride.timer && !seen('smoke') && !f.log.slice(n).some((e) => e.m && e.m.op === 'value' && (e.m.ref === s.V.road.ref || e.m.ref === s.V.clock.ref)), 'standing: nothing moves'); }
        // it pulls away: road, car, smoke; faster is faster; steady: less smoke; slowing: none; stopped: all of it still
        const drive = async (from, to, ms) => { const t0 = Date.now(), at = f.now(); let puffs = 0, n = f.log.length; while (Date.now() - t0 < ms) { const v = from + (to - from) * (Date.now() - t0) / ms; s.update(Object.assign({}, RUN, { speed: Math.round(v), speedNow: v, moving: v > 3 })); s.speed(Math.round(v), v); await sleep(50); } puffs = f.log.slice(n).filter((e) => e.m && e.m.op === 'uniform' && e.m.ref === s.L.smoke.ref).length; return { puffs: puffs / (ms / 1000), phase: s.ride.phase, frames: of(s.V.road).length, at: at }; };
        const p0 = s.ride.phase, a = await drive(0, 60, 1500), smoke1 = seen('smoke'), b = await drive(60, 120, 1500), c = await drive(120, 120, 1800), p1 = s.ride.phase, d = await drive(120, 40, 1300), dark = !seen('smoke') || !s.ride.living(), e = await drive(40, 0, 1200);
        assert.ok(smoke1 && a.puffs >= 3, 'smoke as it pulls away: ' + a.puffs); assert.ok(c.puffs < b.puffs && c.puffs > 0, 'less when it rolls evenly: ' + [b.puffs, c.puffs]); assert.ok(d.puffs < 1 && dark, 'none while it slows: ' + d.puffs); assert.ok(b.phase - a.phase > a.phase - p0, 'faster is faster'); assert.ok(p1 > 5);
        { const q = of(s.V.road); assert.ok(q.every((v) => v.length === 4 && v[0] >= 0 && v[0] < 1 && v[1] >= 0 && v[1] < 1 && Math.abs(v[2]) <= 42 && Math.abs(v[3]) <= 2 && v[2] % 1 === 0 && v[3] % 1 === 0), 'whole pixels, inside its layer'); assert.ok(new Set(q.map((v) => v[2])).size > 6, 'it moves in its lane'); }
        // the scenery with it: trees and flags post by post, the hills and the clouds to the side, in whole pixels, never past what the strips hold
        { const q = of(s.V.far); assert.ok(q.length > 60 && q.every((v) => v.length === 4 && v[0] >= 0 && v[0] < K.LAP && v[1] % 1 === 0 && Math.abs(v[1]) <= 81 && v[2] % 1 === 0), 'inside its strips'); assert.ok(new Set(q.map((v) => v[0])).size > 60 && new Set(q.map((v) => v[1])).size > 15 && new Set(q.map((v) => v[2])).size > 10, 'trees, hills and clouds move'); }
        s.update(V0); s.speed(0, 0); await sleep(1500); assert.ok(!s.ride.timer && !seen('smoke')); assert.deepStrictEqual(of(s.V.road).slice(-1)[0].slice(2), [0, 0], 'the car back in its place'); { const n = f.log.length; await sleep(500); assert.ok(!f.log.slice(n).some((x) => x.m && x.m.op === 'value' && x.m.ref === s.V.road.ref), 'and it stands'); }
        // standing, the revs move it (1.31.1): none at idle, faster the higher, the smoke as they rise; back at idle all stands; an open belt does not matter there
        { const rev = async (from, to, ms, more) => { const t0 = Date.now(), p = s.ride.phase; while (Date.now() - t0 < ms) { s.rpm(from + (to - from) * (Date.now() - t0) / ms); if (more) s.update(Object.assign({}, V0, { rpm: s.d.rpm }, more)); await sleep(50); } return s.ride.phase - p; };
          s.update(Object.assign({}, V0, { rpm: 750 })); assert.strictEqual(await rev(750, 1200, 500), 0, 'idle: it stands'); assert.ok(!s.ride.timer);
          await rev(1200, 3000, 500); assert.ok(seen('smoke') && s.ride.timer, 'smoke as they rise'); const lo = await rev(3000, 3000, 900); await rev(3000, 6500, 500); const hi = await rev(6500, 6500, 900); assert.ok(lo > 0.8 && hi > lo * 1.3, 'higher is faster: ' + [lo, hi]); assert.strictEqual(s.said.speed, '0');
          await rev(6500, 750, 600); await sleep(1500); assert.ok(!s.ride.timer && !seen('smoke')); assert.deepStrictEqual(of(s.V.road).slice(-1)[0].slice(2), [0, 0], 'idle again: the car in its place');
          assert.ok(await rev(4000, 4000, 500, { belts: [2, -1, -1, -1] }) > 0, 'parked without a belt'); assert.strictEqual(await rev(4000, 4000, 300, { doors: [1, 0, 0, 0, 0, 0] }), 0, 'an open door');
          s.update(Object.assign({}, V0, { rpm: null })); s.rpm(null); await sleep(1200); assert.ok(!s.ride.timer, 'revs not known: it stands'); assert.ok(K.revKmh(1200, 7000) === 0 && K.revKmh(9000, 7000) === 170); const w = s.ride.s.d; s.ride.s.d = Object.assign({}, RUN, { speedNow: 60, rpm: 7000 }); assert.strictEqual(s.ride.going(), 60, 'driving: the speed alone'); s.ride.s.d = w; }
        // a warning, or BMW showing something: it stands at once, the instruments go on; over: it goes on
        await drive(80, 80, 500); assert.ok(s.ride.timer); s.update(Object.assign({}, RUN, { doors: [1, 0, 0, 0, 0, 0] })); assert.ok(!s.ride.timer); await sleep(30); assert.strictEqual(s.said.trip, 'DOOR OPEN'); Array.from('DOOR BONNET BOOT OPEN').forEach((c) => assert.ok(K.fonts().pkbar.glyphs.has(c.charCodeAt(0)), c)); ['DOOR OPEN', 'BONNET OPEN', 'TRIP  \u00a01234 km'].forEach((t) => assert.ok(K.fonts().pkbar.measure(t, K.fonts().pkbar.lineHeight).width <= 514, t)); assert.ok(!seen('smoke')); { const n = of(s.V.road).length, h = of(s.V.far).slice(-1)[0]; s.speed(91, 91); await sleep(300); assert.strictEqual(of(s.V.road).length, n); assert.ok(h.some(Boolean)); assert.deepStrictEqual(of(s.V.far).slice(-1)[0], h, 'the scenery stands where it is'); assert.strictEqual(s.said.speed, '91'); }
        await drive(80, 80, 300); assert.ok(s.ride.timer); f.send({ ev: 'target', target: 'panel', state: 'parked' }); await sleep(60); assert.ok(!s.ride.timer, 'BMW shows something: at once'); f.send({ ev: 'target', target: 'panel', state: 'shown' }); await sleep(60); assert.ok(s.ride.timer, 'and on');
        // the brake lights, measured from the speed (1.34.0): braking lights them within half a second and once, lifting and rolling out do not, steady or faster: off; standing: on, in P too (1.35.0)
        { const run = (list, stage, hz) => { const b = new D.Braking(), out = []; let t = 1e6, v = list[0][1]; list.forEach((q) => { const n = Math.round(q[0] * hz); for (let i = 0; i < n; i++) { t += 1000 / hz; v = Math.max(0, v + q[2] * 3.6 / hz); const seen = Math.round((v + 0.03 * Math.sin(i * 2.1)) / 0.015625) * 0.015625; b.speed(seen, t); out.push([t, b.now(stage || 'D', true, t), v]); } }); return out; }, on = (l) => l.filter((q) => q[1] === true).length, turns = (l) => l.reduce((n, q, i) => n + (i && q[1] !== l[i - 1][1] ? 1 : 0), 0);
          for (const hz of [10, 20, 50]) { assert.strictEqual(on(run([[3, 100, 0], [4, 0, 1.5], [6, 0, -0.7]], 'D', hz)), 0, hz + ': steady, faster, lifted'); const l = run([[2, 100, 0], [4, 0, -2.5], [2, 0, 0.3]], 'D', hz), first = l.findIndex((q) => q[1] === true) / hz; assert.ok(first > 2 && first < 2.45 && turns(l) === 2 && l[l.length - 1][1] === false, hz + ': braking: ' + [first, turns(l)]); const st = run([[1, 30, 0], [6, 0, -3]], 'D', hz); assert.ok(turns(st) === 1 && st[st.length - 1][1] === true && st[st.length - 1][2] === 0, 'to a stand, and held'); }
          const b = new D.Braking(); b.speed(0, 1000); b.speed(0, 1200); assert.deepStrictEqual(['P', 'N', undefined, 'D', 'R'].map((q) => b.now(q, true, 1200)), [true, true, null, true, true]); assert.strictEqual(b.now('D', false, 1200), null); const c = new D.Braking(); for (let i = 0; i < 20; i++) c.speed(80 - i * 1.2, 1000 + i * 100); assert.strictEqual(c.now('D', true, 2900), true); assert.strictEqual(c.now('D', true, 2900 + D.BRAKE.stale + 1), false, 'the speed no longer comes: off'); c.speed(20, 9000); assert.strictEqual(c.now('D', true, 9000), false, 'a gap is no braking'); }
        { s.speed(60, 60, true); await sleep(30); assert.strictEqual(uni('car', 'u_brake'), '1', 'at once with the speed'); s.speed(59, 59, false); await sleep(30); assert.strictEqual(uni('car', 'u_brake'), '0'); }
        assert.strictEqual(uni('car', 'u_brake'), '0'); s.update(Object.assign({}, RUN, { brake: true })); await sleep(30); assert.strictEqual(uni('car', 'u_brake'), '1'); s.update(RUN); await sleep(30); assert.strictEqual(uni('car', 'u_brake'), '0'); { const q = new D.CarData({}); assert.strictEqual(q.now({ speed: 'kmh', temp: 'c', power: 'ps' }).brake, null, 'no speed: not known'); q.way = 42; assert.strictEqual(q.now({ speed: 'kmh', temp: 'c', power: 'ps' }).way, '42'); }
        // the BC button: the left frame's pages
        for (const q of [['trip', 'AVG --', '-- km'], ['power', '7 PS', '-- NM'], ['temps', 'OIL 90\u00b0C', 'H2O 88\u00b0C'], ['g', 'LAT 0.00', 'LON 0.00']]) { if (q[0] === 'g') { assert.ok(s.next()); await sleep(480); assert.ok(s.page === 'tyres' && s._on('ty_car') && !s._on('fuel') && !s._on('p_a')); } assert.ok(s.next()); await sleep(480); assert.deepStrictEqual([s.page, s.said.p_a, s.said.p_b], q); assert.ok(!s._on('fuel') && !s._on('range') && s._on('p_a')); } s.next(); await sleep(480); assert.ok(s.page === 'empty' && s._on('fuel') && !s._on('p_a'));
        // nothing known: dashes, no level, never made up
        s.update(Object.assign({}, V0, { speed: null, speedNow: null, rpm: null, fuel: null, range: null, gear: '', clock: null, way: null, outside: null, modeName: '', mode: null })); await sleep(30); assert.deepStrictEqual(['speed', 'gear', 'mode', 'range', 'clock', 'trip'].map((k) => s.said[k]), ['--', '-', '--', '-- km', '--:--', 'TRIP  \u00a0-- km']); assert.strictEqual(uni('fuel', 'u_fill'), '-1');
        // off: its clock gone, the road the picture's again
        await drive(90, 90, 300); const ride = s.ride; s.show(false, true); assert.ok(!ride.timer && ride.phase === 0); await sleep(50); assert.deepStrictEqual(of(s.V.far).slice(-1)[0], [0, 0, 0, 0], 'the scenery the picture\'s own'); { const n = f.log.length; await sleep(300); assert.ok(!f.log.slice(n).some((x) => x.m && x.m.op === 'value'), 'nothing goes on'); } s.show(true); await until(() => s.state === 'shown', 4000, 'again'); await drive(50, 50, 200); const r2 = s.ride; s.close(); assert.ok(!r2.timer); f.close();
        // not allowed to move (as it comes): the instruments alone
        { const f2 = await fake.start(S('pq')), q = make(S('pq'), { theme: TH, page: 'empty', pages: ['empty'] }); q.update(RUN); q.show(true); await until(() => q.state === 'shown', 9000, 'still'); q.speed(120, 120); await sleep(300); assert.ok(!q.ride.timer && !f2.layers.get(q.L.smoke.ref).visible && q.said.speed === '120'); assert.deepStrictEqual(q.broken(), []); q.close(); f2.close(); }
        // the renderer will not draw a part it needs; the car's other redlines
        { const f2 = await fake.start(S('pb'), { refuse: (m) => m.op === 'layer' && /floor[(]x [/] 6[.]5[)]/.test(m.fs || '') && 'no' }), q = make(S('pb'), { theme: TH, page: 'empty', pages: ['empty'], log: HIDE }); q.update(RUN); await until(() => q.built, 3000, 'built'); await sleep(100); assert.deepStrictEqual(q.broken(), ['tach']); q.close(); f2.close(); }
        for (const red of [4500, 6500, 8250, 9000]) { const f2 = await fake.start(S('pd')), q = make(S('pd'), { theme: TH, page: 'empty', pages: ['empty'], redline: red }); q.update(RUN); q.show(true); await until(() => q.state === 'shown', 9000, 'redline ' + red); assert.strictEqual(q.said['n' + T.revMax(red) / 1000], String(T.revMax(red) / 1000)); q.close(); f2.close(); }
        console.log('ok   POCKET RACER 1989: parked and driving, its road moves by the car\'s own speed; stands for warnings; whole pixels; clear of BMW\'s lamps');
    }
    // no shader too much for the car's cluster: its renderer restarts when one pass takes 1.2 s (1.24.0's POCKET RACER: 60 looks at pictures and 2000 operations in one, the cluster went dark)
    {
        const { cost } = require(path.join(__dirname, '..', '..', 'tools', 'cluster_preview', 'shader_cost')); assert.deepStrictEqual(cost('float b(float x) { return texture2D(t, x).r + texture2D(t, x).g; }\nvoid main() {\n for (int i = 0; i < 4; i++) { a += b(1.0); }\n c = b(2.0);\n}').looks, 10);
        for (const th of ALL) {
            const f = await fake.start(S('co')), s = make(S('co'), { theme: th, start: () => true, end: true, motion: true, pages: M.pagesFor(M.clean(() => undefined)) }); s.update(VAL); s.show(true); await until(() => s.state === 'shown', 15000, th + ' shown'); await sleep(900);
            const seen = new Map(); f.log.forEach((e) => { if (e.m && e.m.fs) seen.set(e.m.fs, e.m.ref); }); let top = { ops: 0 }, looks = 0; assert.ok(seen.size > 8);
            seen.forEach((ref, fs) => { const c = cost(fs), k = Object.keys(s.L).find((q) => s.L[q].ref === ref) || ref; looks = Math.max(looks, c.looks); if (c.ops > top.ops) top = { ops: c.ops, k: k }; assert.ok(c.looks <= 8 && c.ops <= 900, th + ' ' + k + ': too much for the cluster: ' + JSON.stringify(c)); });
            // a picture's rows go over in fours of bytes: one of another width comes out slanted on the car (POCKET RACER's was 1498 wide: the owner's photo, 2026-12-26)
            f.ops('asset').forEach((m) => { const by = { r8: 1, rg8: 2, rgb8: 3 }[m.format]; if (by) assert.strictEqual(m.w * by % 4, 0, th + ': a picture ' + m.w + ' wide'); });
            console.log('     (' + th + ': ' + seen.size + ' shaders, the heaviest ' + top.k + ' ' + top.ops + ' operations, ' + looks + ' looks at most)'); s.close(); f.close();
        }
        console.log('ok   every shader light enough for the car\'s cluster');
    }
    /* nothing opens before every shader is made ready, the start animation least of all (1.31.0: each made under it stood the cluster still for 0.2 s); a part that never is, is not waited for forever. STOP while they open: closes at once */
    {
        const f = await fake.start(S('fi'), { never: (l) => l.kind === 'effect' && l.z === 46 }); let due = true; const s = make(S('fi'), { start: () => due, log: { info() {}, warn() {} } });
        s.update(VAL, MEDIA, NAV); s.show(true); await until(() => s.state === 'arming', 3000, 'arming'); await until(() => f.panel === 'shown', 2000, 'panel'); let t0 = Date.now(); await until(() => s.state === 'start', 9000, 'the start'); assert.ok(Date.now() - t0 > 5500, 'the start waits for all: ' + (Date.now() - t0)); assert.ok(Object.keys(s.missing).length > 0, 'and says which was missing');
        s.show(false, true); due = false; await sleep(30); s.show(true); await until(() => f.panel === 'shown', 2000, 'panel'); t0 = Date.now(); await until(() => s.state === 'intro', 6000, 'the gauges'); assert.ok(Date.now() - t0 > 2500, 'the gauges wait for all: ' + (Date.now() - t0));
        await sleep(300); t0 = Date.now(); s.show(false); assert.strictEqual(s.state, 'closing'); const at = s.V.rev.is[0]; assert.ok(at > 0 && at < 1); await until(() => s.state === 'ready', 700, 'closed'); await sleep(1500); assert.strictEqual(s.state, 'ready', 'and nothing opens it again'); assert.ok(Array.from(f.layers.values()).every((l) => l.canvas || !l.visible));
        s.close(); f.close();
    }
    /* ---------- the M start animation: only when due, only standing in P; gone at once when the car moves or on the BC button ---------- */
    { const O = require(path.join(A, 'start')); assert.ok(O.END < 10 && O.GAUGES < O.END); }
    for (const th of ALL) {
        const f = await fake.start(S('sa')); let due = true, seen = [], n = 0; const s = make(S('sa'), { theme: th, page: 'power', pages: ['nav', 'power', 'empty'], start: () => { n++; return due; } }), P0 = Object.assign({}, VAL, { moving: false, speed: 0, gear: 'P', rpm: 750 });
        s.on('state', (x) => seen.push(x)); const sent = () => f.log.filter((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.start.ref).map((e) => Number(e.m.v)), lit = () => { const l = f.layers.get(s.L.start.ref); return !!l.visible; }, go = async (st, ms) => until(() => s.state === st, ms || 3000, th + ' ' + st);
        s.update(P0, MEDIA, NAV); s.show(true); await go('start');
        { const l = f.layers.get(s.L.start.ref); if (th === 'pocket_racer') assert.ok(lit() && l.w === 1920 && l.h === 720 && /open_\(a \+/.test(l.fs), 'the whole panel: BMW\'s lamps in it stay lit'); else assert.ok(l.x === 0 && l.y === 0 && l.w === 1920 && l.h === 720 && lit(), 'the whole panel'); assert.ok(th === 'pocket_racer' || /gearFree[(]p[)];/.test(l.fs) && /1377[.]0 - p[.]x, p[.]x - 1463[.]0[)], 653[.]0 - p[.]y/.test(l.fs), 'never in BMW\'s gear window'); assert.ok(f.ops('link').some((m) => m.ref === s.L.ground.ref && m.name === 'u_start') && f.ops('link').some((m) => m.ref === s.L.start.ref && m.name === 'u_live')); }
        { const vis = new Set(Object.keys(s.L).filter((k) => s._on(k)).map((k) => (f.ops('layer').find((l) => l.ref === s.L[k].ref) || {}).fs)).size; assert.ok(vis <= 15, vis + ' shaders, and the HUD\'s one or two'); }
        await sleep(400); s.next(); assert.strictEqual(s.state, 'intro', 'the BC button: the gauges'); await go('shown'); await sleep(40); assert.ok(!lit() && sent().slice(-1)[0] === 0 && s.page === 'power', 'nothing of it left');
        assert.ok(s.replay()); await go('start'); s.update(Object.assign({}, P0, { moving: true, speed: 9, gear: 'D1' }), MEDIA, NAV); assert.strictEqual(s.state, 'intro', 'the car moves: the gauges'); assert.ok(s.V.start.is[0] >= s.start.END, 'BMW\'s lamps free at once'); await go('shown', 700);
        s.update(P0, MEDIA, NAV); s.replay(); await go('start'); s.show(false, true); assert.strictEqual(s.state, 'ready'); await sleep(40); assert.ok(Array.from(f.layers.values()).every((l) => l.canvas || !l.visible), 'off at once');
        due = false; seen = []; s.show(true); await go('shown'); assert.ok(seen.indexOf('start') < 0, 'not due'); s.show(false, true);
        due = true; seen = []; s.update(Object.assign({}, P0, { gear: 'D1' }), MEDIA, NAV); s.show(true); await go('shown'); assert.ok(seen.indexOf('start') < 0, 'not in D'); s.show(false, true); await sleep(20);
        s.update(P0, MEDIA, NAV); s.show(true); await go('start'); const t0 = Date.now(), live = f.ops('animate').length; await go('shown', 12000); const ms = Date.now() - t0; const own = /^(black_unit_01|pocket_racer|anya)$/.test(th); const short = th === 'black_unit_01' || th === 'pocket_racer'; assert.ok(ms > (short ? 2000 : own ? 3700 : 8300) && ms < (short ? 3600 : own ? 5000 : 9900), ms + ' ms'); assert.ok(f.ops('animate').length - live >= (short ? 1 : own ? 2 : 4), 'the dead man\'s value goes on'); { const q = sent().slice(short ? -110 : own ? -150 : -300); assert.ok(q.length > (short ? 80 : own ? 120 : 250), 'smooth: ' + q.length); }
        s.close(); f.close();
    }
    console.log('ok   the M start animation: once when due, in P only, the BC button and driving end it, over the whole panel but the gear window');
    // every HUD's writing from its own font's picture
    for (const th of ALL) {
        const f = await fake.start(S('hf')), s = new HudScene({ theme: th, redline: 7000, shift: 6700, socket: S('hf'), log: QUIET }), of = (op) => f.hudLog.filter((e) => e.m && e.m.op === op).map((e) => e.m);
        s.update(VAL); s.show(true); await until(() => s.state === 'shown', 4000, th + '\'s HUD'); await sleep(40);
        const as = new Map(of('asset').map((m) => [m.ref, m])); of('bind').forEach((b) => assert.ok(as.has(b.asset), th + ': a font that was never sent'));
        ['gear', 'rev', 'oil', 'cool'].forEach((k) => { const a = as.get(of('bind').filter((b) => b.ref === s.L[k].ref)[0].asset), F = s.L[k].font; assert.deepStrictEqual([a.w, a.h], [F.w, F.h], th + ' ' + k); });
        s.close(); f.close();
    }
    // APEX, and the measuring frame in its place
    for (const frame of [false, true]) {
        const f = await fake.start(S('hm')), s = new HudScene({ theme: 'msport', redline: 7000, shift: 6700, top: 160, frame: frame, socket: S('hm'), log: QUIET });
        s.update(VAL); s.show(true); await until(() => s.state === 'shown', 4000, 'APEX shown');
        const L = Array.from(f.hudLayers.values());
        assert.strictEqual(s.id, 'msport'); assert.strictEqual(L.length, frame ? 2 : 9);
        if (!frame) {     // the first page's shaders and the HUD's: all in the renderer's first go
            const fc = await fake.start(S('fst')), c = new ClusterScene({ theme: 'msport', redline: 7000, shift: 6700, pages: ['trip', 'nav', 'media', 'g'], page: 'trip', socket: S('fst'), log: QUIET });
            c.update(VAL, MEDIA, NAV); await until(() => c.built, 3000, 'built'); await sleep(100);
            for (const pg of ['trip', 'nav', 'media', 'g']) { c.page = pg; const set = new Set(L.map((l) => l.fs)); c._list().forEach((k) => set.add(fc.layers.get(c.L[k].ref).fs)); assert.ok(set.size <= require(path.join(A, 'scene')).FIRST, pg + ': ' + set.size + ' shaders'); if (pg === 'trip') console.log('     (' + set.size + ' shaders at the start)'); }
            c.close(); fc.close();
        }
        if (!frame) assert.ok(L.every((l) => l.y >= 158 && l.y + l.h <= 330 || /u_atlas/.test(l.fs)), 'under the top edge');
        await sleep(1400); s.rpm(6900); await sleep(40);
        assert.strictEqual(f.hudLog.some((e) => e.m && e.m.name === 'u_shift' && e.m.v === '1'), !frame);
        // BCS NAV's card beside it: the coolant's place goes and comes back
        if (!frame) {
            const gone = () => L.filter((l) => !l.visible).length, c = s.corner(); assert.ok(c.x > 460 && c.x < 500 && c.y > 245 && c.y < 275, JSON.stringify(c));
            s.beside(true); await sleep(40); assert.strictEqual(gone(), 2, 'the coolant\'s name and value'); s.beside(false); await sleep(40); assert.strictEqual(gone(), 0);
            const m = f.hudLog.filter((e) => e.m && e.m.name === 'u_side').map((e) => String(e.m.v)); assert.deepStrictEqual(m, ['1', '0', '1']);
        } else assert.strictEqual(s.corner(), null);
        s.show(false, true); await sleep(60); assert.ok(L.every((l) => !l.visible), 'off at once'); assert.strictEqual(s.corner(), null); s.close(); f.close();
    }
    // held: on the display, clear, until the cluster's start; both then play together
    {
        const f = await fake.start(S('hh')), s = new HudScene({ theme: 'msport', redline: 7000, shift: 6700, socket: S('hh'), log: QUIET });
        s.hold(true); s.update(VAL); s.show(true); await until(() => s.ready(), 4000, 'ready'); await sleep(200); assert.strictEqual(s.state, 'arming');
        assert.ok(Array.from(f.hudLayers.values()).every((l) => l.visible) && !f.hudLog.some((e) => e.m && e.m.op === 'value' && e.m.ref === s.V.rev.ref && Number(e.m.v) > 0), 'there but clear');
        s.hold(false); assert.strictEqual(s.state, 'shown'); s.close(); f.close();
    }
    {
        const f = await fake.start(S('n'), { hudTargets: 'map:1088x480,panel:1920x720' }), s = new HudScene({ theme: 'msport', redline: 7000, shift: 6700, socket: S('n'), log: QUIET });
        s.update(VAL); s.show(true); await until(() => s.state === 'none', 2000, 'a car without a HUD'); assert.strictEqual(f.hudLayers.size, 0); s.close(); f.close();
    }
    console.log('ok   the HUD on both sizes, off at once');

    /* ---------- the real renderer, where it is built ---------- */
    const host = path.join(ROOT, 'native', 'bcs-nav-render', 'build', 'host', 'host_service');
    if (fs.existsSync(host)) {
        const p = cp.spawn(host, [S('real')], { stdio: ['pipe', 'ignore', 'ignore'] });
        await until(() => fs.existsSync(S('real')), 4000, 'host_service');
        for (const th of ALL) {
            const s = make(S('real'), { theme: th, start: () => true, end: true, redline: 8750, shift: 8450, motion: true, pages: M.pagesFor(M.clean(() => undefined)) }); assert.strictEqual(s.pages.length, th === 'pocket_racer' ? 6 : 8);
            s.refusals = 0;
            s.update(VAL, MEDIA, NAV); s.show(true);
            s.update(Object.assign({}, VAL, { moving: false, speed: 0, gear: 'P' }), MEDIA, NAV); await until(() => s.state === 'start', 12000, 'the M start animation on the real renderer');
            await until(() => s.state === 'shown', 22000, th + ' on the real renderer');
            assert.ok(Object.keys(s.L).length <= 64, Object.keys(s.L).length + ' layers');
            for (let i = 0; i < 7; i++) { s.next(); await sleep(450); { const off = s._list().filter((k) => s.layerState.get(s.L[k].ref) !== 'shown'); assert.deepStrictEqual(off, [], th + ' ' + s.page); } s.rpm(2000 + i * 2400); s.g(0.1 * i, 0.2); s.update(Object.assign({}, VAL, { speed: 10 * i }), MEDIA, NAV); }
            await sleep(200);
            const off = s._list().filter((k) => s.layerState.get(s.L[k].ref) !== 'shown');
            assert.deepStrictEqual(off, [], th + ': every layer shown');
            assert.strictEqual(s.refusals, 0, th + ': nothing refused');
            // its HUD beside it, as in the car
            {
                const h = new HudScene({ theme: th, redline: 7000, shift: 6700, socket: S('real'), log: QUIET });
                h.update(VAL); h.show(true);
                await until(() => h.state === 'shown', 9000, th + '\'s HUD on the real renderer');
                h.rpm(6900); await sleep(250);
                assert.strictEqual(h.refusals, 0, th + '\'s HUD: nothing refused'); assert.strictEqual(s.refusals, 0, th + ': nothing refused beside its HUD'); assert.strictEqual(s.state, 'shown');
                h.close();
            }
            await until(() => s.layerState.get(s.L.end.ref) === 'shown', 5000, 'the shutdown made ready');
            s.refusals = 0; s.update(Object.assign({}, VAL, { modeName: 'SPORT', doors: [1, 0, 0, 0, 0, 0] }), MEDIA, NAV); await sleep(300); assert.strictEqual(s.refusals, 0, th + ': a door open, nothing refused'); assert.strictEqual(s.layerState.get(s.L[th === 'id7_m' ? 'shelf' : 'car'].ref), 'shown');
            s.show(false, false, true); assert.ok(s.shutting); await until(() => s.state === 'ready', 3000, 'shut down'); assert.strictEqual(s.refusals, 0, th + ': the shutdown animation, nothing refused');
            s.close();
            await sleep(100);
        }
        p.kill();
        console.log('ok   the real bcs-nav-render takes the theme, nothing refused');
    } else console.log('--   bcs-nav-render not built here: not tested against it');

    /* ---------- the app ---------- */
    const stage = path.join(ROOT, 'dist', 'bcs_cluster_theme');
    const f = await fake.start(S('cr.sock'));
    const ups = new Set(), upd = net.createServer((c) => { ups.add(c); c.on('error', () => {}); c.on('close', () => ups.delete(c)); });
    await new Promise((r) => upd.listen(S('updater.sock'), r));
    const lockNow = (on) => ups.forEach((c) => c.write(JSON.stringify({ type: 'state', sources: [{ id: 'f', type: 'https', label: FEED_BASE + '?id=a&v=3', status: 'ok' }], components: on ? [{ id: 'bcs_store', installed: '3.5.4' }, { id: 'bcs-remote-lock', source: 'f' }] : [{ id: 'bcs_store', installed: '3.5.4' }] }) + '\n'));
    fs.mkdirSync(S('nav')); fs.mkdirSync(S('data')); fs.writeFileSync(S('nav/status.json'), JSON.stringify({ state: 'showing' }));
    Object.assign(process.env, { BCS_CLUSTER_CR: S('cr.sock'), BCS_UPDATER_SOCK: S('updater.sock'), BCS_LOCK_AGAIN: '0', BCS_NAV_MAP_DIR: S('nav'), BCS_NAV_D_SOCK: S('navd.sock'), MGU_RENDERD_FILE: S('stream.bin') });
    const { headUnit } = require('./hu-stub');
    if (!fs.existsSync(S('data'))) fs.mkdirSync(S('data'));
    fs.writeFileSync(S('data/lock-state'), '0');     // BCS has opened this car
    const hu = headUnit(stage, { dataDir: S('data'), fresh: true, image: () => Promise.resolve(), log: { info() {}, warn() {}, debug() {}, error(m, e) { throw e || new Error(m); } } });
    const disp = hu.display, H = {};
    { const pres = disp.present.bind(disp); disp.present = (n, cv, si) => { hu.lastCv = cv; return pres(n, cv, si); }; }
    hu.ctx.signals = { watch: async (i, n, h) => { Object.keys(h).forEach((k) => { (H[k] = H[k] || []).push(h[k]); }); return {}; } };
    const feed = (k, v) => (H[k] || []).forEach((h) => h(v));
    hu.ctx.onPageFocus = (fn) => { disp.onPageFocus = fn; };
    const strs = [], RecP = require(path.join(hu.kitDir, 'record')).Recorder.prototype, rText = RecP.text;
    RecP.text = function (str) { strs.push(String(str)); return rText.apply(this, arguments); };
    disp.gpu.touch = true;
    hu.start();
    disp._place();
    const { Canvas } = require(path.join(hu.kitDir, 'canvas')), { play } = require(path.join(hu.kitDir, 'record'));
    let drawn = '';
    const frame = async () => { strs.length = 0; await hu.loopFn(); if (strs.length) drawn = strs.join(' | '); return drawn; };
    const shot = (name) => { if (!process.env.SHOTS || !hu.lastCv) return; const src = hu.lastCv, c = new Canvas(src.w || 1600, (src.h || 520) + ((disp.place && disp.place.extra) || 0)); play(src.words(), c); fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), c.png()); };
    const tap = async (key) => { const t = disp.pageTargets.find((x) => x.key === key) || (key === 'act:start' && disp.pageTargets.find((x) => x.key === 'act:use'));        /* (STOP, and once stopped "Use this theme") */ assert.ok(t, key + ' in ' + disp.pageTargets.map((x) => x.key).join(', ')); t.run(); await sleep(80); return frame(); };
    let kmh = 0;
    const speed = setInterval(() => { if (kmh !== null) feed('statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(kmh * 64) }); }, 100);
    feed('statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 'P' });
    const visible = () => Array.from(f.layers.values()).filter((l) => l.visible && !l.canvas).length;
    const glyphsOf = (l) => { const u = f.ops('uniform').filter((m) => m.ref === l.ref && m.name === 'u_g').slice(-1)[0]; return u ? String(u.v).split(/[ ,]+/).map(Number).filter((x, i) => i % 4 > 1).join() .replace(/(,0,0)+$/, '') : ''; };
    const t = (k) => Array.from(f.layers.values()).some((l) => l.visible && /u_atlas/.test(l.fs || '') && Object.keys(fonts()).some((n) => glyphsOf(l) === layOut(fonts()[n], k, 900, 40, 'left', 40).filter((x, i) => i % 4 > 1).join().replace(/(,0,0)+$/, '')));
    await hu.ui.open('VIEW');
    let pg = await frame();
    assert.ok(/Before you start/.test(pg)); shot('1-disclaimer');
    await sleep(500);
    assert.strictEqual(f.ops('layer').length, 0, 'before I agree: nothing is even made');
    await tap('risk:ok');
    pg = await frame(); assert.ok(/USE THIS THEME/.test(pg) && !/COMFORT|ECO PRO|All modes|driving modes above/.test(pg) && /M SPORT/.test(pg), pg); shot('2-stopped');
    await sleep(1200); assert.strictEqual(f.ops('layer').length, 0, 'not started: nothing made, nothing shown, however long');
    // only looked at: nothing on the cluster. Then put on, without waiting for the driving mode
    const hudOn = () => Array.from(f.hudLayers.values()).some((l) => l.visible);
    pg = await tap('set:theme:id7_m'); await sleep(900); assert.strictEqual(f.ops('layer').length, 0, 'looked at, not put on'); assert.ok(/Puts ID7 M on the cluster/.test(await frame())); await tap('set:theme:msport');
    const use = async (id) => { await tap('set:theme:' + id); return disp.pageTargets.some((x) => x.key === 'act:use') ? tap('act:use') : frame(); };
    await tap('act:use');
    feed('statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 5 });
    await until(() => visible() > 10, 6000, 'on the cluster after START'); await until(() => hudOn(), 6000, 'the HUD with it');
    // the M start animation, once after START; its switch off for all that follows
    await sleep(1500); pg = await frame(); assert.ok(/Starting/.test(pg), 'the start plays: ' + pg);
    await tap('set:tab:start'); await frame(); shot('9-start-first'); await tap('set:start_anim'); await tap('set:tab:theme');
    for (let i = 0; i < 60 && !/M SPORT: On the cluster/.test(pg); i++) { await sleep(250); pg = await frame(); }
    await sleep(INTRO_MS + 500); pg = await frame();
    assert.ok(/M SPORT: On the cluster/.test(pg) && /STOP/.test(pg) && /On the HUD now \| Gauges/.test(pg) && /IN USE/.test(pg), pg); shot('2-theme');
    assert.ok(t('P') && t('0'), 'the gear and the speed');
    // BLACK UNIT 01 from the Theme page, its two switches, BMW's own the moment the car rolls, and M SPORT back
    {
        const wait = async (re, what) => { for (let i = 0; i < 60 && !re.test(pg); i++) { await sleep(250); pg = await frame(); } assert.ok(re.test(pg), what + ': ' + pg); }, plates = () => f.log.filter((e) => e.m && e.m.op === 'asset' && e.m.format === 'etc2rgb').length;
        const n0 = plates(); pg = await tap('set:theme:black_unit_01'); await wait(/BLACK UNIT 01: On the cluster/, 'on the cluster'); await sleep(INTRO_MS + 500); pg = await frame(); shot('11-black-unit'); assert.ok(/Moving art/.test(pg) && /Dial to/.test(pg), pg); assert.strictEqual(plates() - n0, 4, 'the three poses and the smoke');
        await tap('set:art_motion'); pg = ''; await wait(/BLACK UNIT 01: On the cluster/, 'still'); assert.strictEqual(plates() - n0, 5, 'one plate'); await tap('set:speed_top:260'); pg = ''; await wait(/BLACK UNIT 01: On the cluster/, 'to 260'); await tap('set:art_motion'); await tap('set:speed_top:330'); pg = ''; await wait(/BLACK UNIT 01: On the cluster/, 'as it was'); await sleep(INTRO_MS + 500);
        kmh = 2; await sleep(700); assert.ok(visible() > 10, 'it rolls: it stays'); kmh = 0; await sleep(300);
        await use('msport'); pg = ''; await wait(/M SPORT: On the cluster/, 'M SPORT back'); await sleep(INTRO_MS + 500); pg = await frame(); assert.ok(!/Moving art/.test(pg));
    }
    // PRESS TO REV: held, the revs climb on our gauges past the shift point; let go, back to the car's own; out of P it ends at once. The engine is off all the while: no decision goes by it
    {
        const rv = () => { const l = Array.from(f.layers.values()).filter((q) => q.visible).map((q) => f.ops('link').find((m) => m.ref === q.ref && m.name === 'u_rpm')).find(Boolean); return l.value; };
        const rpm = () => { const r = rv(), e = f.log.filter((q) => q.m && q.m.ref === r && (q.m.op === 'animate' || q.m.op === 'value') || q.m && q.m.op === 'animate' && q.m.value === r).slice(-1)[0].m; return Number(String(e.op === 'animate' ? e.keys.split(' ').slice(-1)[0].split(':')[1] : e.v)); };
        pg = await frame(); assert.ok(/PRESS TO REV/.test(pg) && !/PRESS TO REV:/.test(pg), pg); const b = disp.pageTargets.find((x) => x.key === 'act:rev'); b.hold(true); await sleep(600); pg = await frame(); assert.ok(/REVVING/.test(pg)); shot('2-revving'); const a = rpm(); await sleep(3600); const top = rpm(); assert.ok(a > 0.05 && a < 0.4 && top > 0.8, 'up: ' + a + ' ' + top);
        b.hold(false); await sleep(2500); assert.ok(rpm() < 0.01, 'back to the car\'s own: ' + rpm()); pg = await frame(); assert.ok(/M SPORT: On the cluster/.test(pg) && !/REVVING/.test(pg));
        b.hold(true); await sleep(900); assert.ok(rpm() > 0.1); feed('statusGearboxDrive', { statusActualGearDrive: '1', statusActualStageDrive: 'D' }); await sleep(400); assert.ok(rpm() < 0.01, 'out of P: gone at once ' + rpm()); pg = await frame(); assert.ok(/PRESS TO REV: only in p/.test(pg) && !disp.pageTargets.some((x) => x.key === 'act:rev'), pg); b.hold(false);
        feed('statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 'P' }); await sleep(300); pg = await frame(); assert.ok(!/PRESS TO REV:/.test(pg));
    }
    ['hud', 'use', 'settings'].forEach(() => 0); for (const p of ['hud', 'use', 'start', 'settings', 'theme']) { pg = await tap('set:tab:' + p); assert.ok(/M SPORT: On the cluster/.test(pg), 'what is active, on every page: ' + pg); }
    await tap('act:start'); await until(() => visible() === 0 && !hudOn(), 3000, 'STOP: BMW\'s own, on the HUD too'); await until(() => f.conns.size === 0, 4000, 'and nothing of ours left there');
    await tap('act:start'); await until(() => visible() > 10 && hudOn(), 9000, 'START again');
    {   // the measuring frame: on the HUD page, parked, gone with the page
        const ruler = () => Array.from(f.hudLayers.values()).filter((l) => l.visible && /u_top/.test(l.fs)).length;
        await tap('set:tab:hud'); await tap('hud_top:more'); await tap('set:ruler');
        await until(() => ruler() === 1, 6000, 'the measuring frame'); await frame(); shot('hud-page-frame');
        await tap('hud_top:less'); await until(() => ruler() === 1, 6000, 'made again');
        await tap('set:tab:theme'); await until(() => !ruler() && hudOn(), 6000, 'the design is back');
    }
    await tap('set:hud'); await until(() => !hudOn(), 3000, 'the HUD off'); assert.ok(visible() > 10, 'the cluster stays');
    await tap('set:hud'); await until(() => hudOn(), 4000, 'the HUD on'); await sleep(INTRO_MS + 1000);
    // STOP: both go in the same moment
    { let c = 0, h = 0; const w = setInterval(() => { const t = Date.now(); if (!c && !visible()) c = t; if (!h && !hudOn()) h = t; }, 5); await tap('act:start'); await until(() => c && h, 3000, 'both off'); clearInterval(w); assert.ok(Math.abs(c - h) < 120, 'cluster and HUD off together: ' + (c - h) + ' ms'); await tap('act:start'); await until(() => visible() > 10 && hudOn(), 9000, 'START again'); await sleep(INTRO_MS);
      // in the middle of the opening too
      await tap('act:start'); await until(() => !visible() && !hudOn(), 700, 'STOP while it opens'); await tap('act:start'); await until(() => visible() > 10 && hudOn(), 9000, 'START again'); await sleep(INTRO_MS + 1500); }
    const navHeard = [];
    // an older BCS NAV shows a turn: it goes first
    fs.writeFileSync(S('nav/card.json'), JSON.stringify({ kind: 'left' })); await until(() => !hudOn(), 4000, 'BCS NAV first'); pg = await tap('set:tab:hud'); assert.ok(/Update BCS NAV/.test(pg), pg);
    // BCS NAV 1.8.33 on its socket: both together; it hears where there is room, and says when it needs the coolant's place
    {
        const heard = navHeard; let conn = null;
        const navd = net.createServer((c) => { conn = c; c.on('error', () => {}); c.write(JSON.stringify({ ev: 'status', beside: 1, hud_small: true, hud_tall: false }) + '\n'); c.on('data', (b) => String(b).split('\n').filter(Boolean).forEach((l) => heard.push(JSON.parse(l)))); });
        await new Promise((r) => navd.listen(S('navd.sock'), r));
        await until(() => hudOn(), 9000, 'the gauges beside BCS NAV\'s turn card'); await until(() => heard.some((m) => m.cmd === 'cluster' && m.on && m.hud && m.hud.x > 0), 4000, 'where there is room');
        const cool = () => Array.from(f.hudLayers.values()).filter((l) => l.visible).length, n = cool();
        conn.write(JSON.stringify({ ev: 'status', beside: 1, hud_small: true, hud_tall: true }) + '\n'); await until(() => cool() === n - 2, 2000, 'a tall card: the coolant makes room');
        await tap('set:tab:theme'); pg = await frame(); assert.ok(/turn card/.test(pg), pg); await tap('set:tab:hud'); await frame(); shot('6-hud');
        conn.write(JSON.stringify({ ev: 'status', beside: 1, hud_small: false, hud_tall: false }) + '\n'); await until(() => cool() === n, 2000, 'and is back');
        await tap('set:hud'); await until(() => heard.length && heard[heard.length - 1].on && !heard[heard.length - 1].hud, 4000, 'our HUD off: BCS NAV has it for itself'); await tap('set:hud'); await until(() => hudOn(), 4000, 'on');
    }
    await tap('hud_size:less'); await sleep(900); await until(() => hudOn(), 4000, 'smaller'); await tap('set:tab:theme');
    await tap('set:hud'); await until(() => !hudOn(), 3000, 'the HUD off alone'); assert.ok(visible() > 10); await tap('act:start'); await until(() => visible() === 0, 3000, 'STOP'); await tap('act:start'); await until(() => visible() > 10, 6000, 'START'); await sleep(1500); assert.ok(!hudOn(), 'the HUD stays off, as chosen'); await tap('set:hud'); await until(() => hudOn(), 6000, 'and on');
    // driving off: it stays, and never goes on the way there
    await sleep(INTRO_MS + 500); let low = 99; const eye = setInterval(() => { low = Math.min(low, visible()); }, 20);
    kmh = 50; feed('statusGearboxDrive', { statusActualGearDrive: 'G3', statusActualStageDrive: 'D' });
    await sleep(1500); clearInterval(eye); assert.ok(low > 10, 'kept from P to 50 km/h');
    await until(() => t('D3'), 300, 'the gear'); feed('statusGearboxDrive', { statusActualGearDrive: 'G4', statusActualStageDrive: 'D' }); await sleep(60); assert.ok(t('D4'), 'a gear change at once'); feed('statusGearboxDrive', { statusActualGearDrive: 'G3', statusActualStageDrive: 'D' }); await sleep(60);
    pg = await tap('set:tab:use'); assert.ok(/speedometer/.test(pg)); shot('3-use');
    await sleep(INTRO_MS + 2000);
    assert.ok(t('53') && t('D3'), '50 km/h as BMW shows it');
    // the BC button, through the car's own selection
    feed('statusKombiSelection', { statusActivationInstrumentPackBC: 1 }); feed('statusKombiSelection', { statusActivationInstrumentPackBC: 2 });
    await sleep(600);
    { const h = f.ops('host').slice(-1)[0]; assert.ok(h && h.shown !== 0 && !h.hide, 'BC: the next page, the map'); }
    // another driving mode: the theme stays
    feed('statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 2 }); await sleep(700); assert.ok(visible() > 10, 'SPORT: it stays'); await tap('set:tab:theme');
    // another theme at 50 km/h, each time: the old one closes, BMW's own stands there meanwhile, the new one opens without start animation, with the speed; no two at once
    {
        const on = { msport: 'M SPORT', mroad: 'M ROAD', black_unit_01: 'BLACK UNIT 01', id7_m: 'ID7 M' }, gaps = []; let most = 0; const eye = setInterval(() => { most = Math.max(most, Array.from(f.layers.values()).filter((l) => l.exclusive && !l.canvas).length); }, 10);
        for (const th of ['black_unit_01', 'mroad', 'id7_m', 'black_unit_01', 'msport']) {
            const n = f.log.length, t0 = Date.now(); let bare = 0, from = 0; const look = setInterval(() => { if (!visible()) { from = from || Date.now(); } else if (from && !bare) bare = Date.now() - from; }, 5);
            await use(th); pg = ''; for (let i = 0; i < 80 && pg.indexOf(on[th] + ': On the cluster') < 0; i++) { await sleep(50); pg = await frame(); } clearInterval(look); assert.ok(pg.indexOf(on[th] + ': On the cluster') >= 0, th + ' at 50 km/h: ' + pg); assert.ok(bare > 0, 'BMW\'s own in between'); gaps.push(((Date.now() - t0) / 1000).toFixed(1) + ' s'); assert.ok(Date.now() - t0 < 5000, 'soon there');
            await sleep(300); assert.ok(t('53'), th + ': the speed'); const id = Array.from(f.layers.values()).filter((l) => /u_start/.test(l.fs || '') && l.visible && !l.exclusive); assert.strictEqual(id.length, 0, 'no start animation while driving'); await until(() => hudOn(), 5000, th + ': its HUD'); assert.ok(f.log.length > n);
        }
        // ID7 M's words: as set, made again in them
        { await use('id7_m'); pg = ''; for (let i = 0; i < 80 && !/ID7 M: On the cluster/.test(pg); i++) { await sleep(100); pg = await frame(); } assert.ok(/English/.test(pg) && /Chinese/.test(pg), pg); shot('13-id7m'); const zh = () => { const l = Array.from(f.layers.values()).filter((q) => q.visible && /idtext|u_atlas/.test(q.fs || '')); return l.length; }; assert.ok(zh() > 5); await tap('set:lang:zh'); pg = ''; for (let i = 0; i < 80 && !/ID7 M: On the cluster/.test(pg); i++) { await sleep(100); pg = await frame(); } assert.ok(/ID7 M: On the cluster/.test(pg), 'in Chinese: ' + pg); await tap('set:lang:auto'); await sleep(600); }
        // two taps, one after the other: the last one counts
        await use('mroad'); await use('black_unit_01'); pg = ''; for (let i = 0; i < 40 && !/BLACK UNIT 01: On the cluster/.test(pg); i++) { await sleep(250); pg = await frame(); } assert.ok(/BLACK UNIT 01: On the cluster/.test(pg), pg); shot('12-drive'); assert.strictEqual(most, 1, 'never two themes in the renderer');
        clearInterval(eye); await use('msport'); pg = ''; for (let i = 0; i < 40 && !/M SPORT: On the cluster/.test(pg); i++) { await sleep(250); pg = await frame(); } await sleep(INTRO_MS); console.log('     (another theme at 50 km/h, from the tap to its gauges: ' + gaps.join(', ') + ')');
    }
    // a parked theme (M ROAD made one here; no theme to choose is): not while the car drives; standing in P it comes with its HUD; rolling: BMW's own back at once
    const TT = require(path.join(stage, 'source', 'javascript', 'themes')); TT.THEMES.mroad.parked = true;
    {
        await use('mroad'); await until(() => visible() === 0 && !hudOn(), 4000, 'at 50 km/h: BMW\'s own'); pg = await frame(); assert.ok(/M ROAD: only standing in P/.test(pg), pg);
        kmh = 0; await sleep(300); assert.strictEqual(visible(), 0, 'standing in D: still BMW\'s own'); feed('statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 'P' });
        await until(() => visible() > 10, 8000, 'in P'); await sleep(INTRO_MS + 700); pg = await frame(); assert.ok(/M ROAD: On the cluster/.test(pg), pg); shot('8-mroad'); await until(() => hudOn(), 4000, 'its HUD with it'); assert.ok(t('P') && t('260'), 'its scale');
        const t0 = Date.now(); feed('statusCarSpeed2', { speedVehicleCentreOfGravity: 70 }); await until(() => visible() === 0 && !hudOn(), 500, 'rolling at 1 km/h'); assert.ok(Date.now() - t0 < 60, 'at once: ' + (Date.now() - t0) + ' ms');
        await until(() => visible() > 10, 8000, 'standing again'); await sleep(400); feed('statusGearboxDrive', { statusActualGearDrive: 'R', statusActualStageDrive: 'R' }); await until(() => visible() === 0, 300, 'R: at once');
        await use('msport'); await until(() => visible() > 10 && hudOn(), 9000, 'M SPORT as before, its HUD too'); kmh = 50; feed('statusGearboxDrive', { statusActualGearDrive: 'G3', statusActualStageDrive: 'D' }); await sleep(INTRO_MS + 900); assert.ok(visible() > 10, 'and it drives'); delete TT.THEMES.mroad.parked;
    }
    // POCKET RACER 1989 while driving: its road moves by the car's speed, stands with the car, and can be switched off; back to M SPORT
    {
        const car_ = () => Array.from(f.layers.values()).some((l) => l.visible && /u_brake/.test(l.fs || '')), roads = () => { const l = Array.from(f.layers.values()).find((x) => x.visible && /float ahead/.test(x.fs || '')), k = l && f.ops('link').filter((m) => m.ref === l.ref && m.name === 'u_road').slice(-1)[0]; return k ? f.ops('value').filter((m) => m.ref === k.value).length : 0; };
        await tap('set:tab:theme'); await use('pocket_racer'); await until(() => car_() && hudOn(), 9000, 'it drives'); await sleep(INTRO_MS + 900); pg = await frame(); assert.ok(/POCKET RACER 1989: On the cluster/.test(pg) && /Moving road/.test(pg) && !/While driving/.test(pg), pg); shot('10-pocket');
        { const n = roads(); await sleep(1000); const q = roads() - n; assert.ok(q >= 20 && q <= 32, 'it moves, 30 times a second: ' + q); }
        await tap('set:racer_motion'); await sleep(700); await until(car_, 9000, 'made again'); await sleep(INTRO_MS + 900); { const n = roads(); await sleep(400); assert.ok(roads() - n <= 0, 'its road still'); } await tap('set:racer_motion'); await sleep(700); await until(car_, 9000, 'made again'); await sleep(INTRO_MS + 900);
        kmh = 0; await sleep(2600); { const n = roads(); await sleep(600); assert.strictEqual(roads(), n, 'the car stands: so does the road'); } kmh = null; await until(() => visible() === 0, 7000, 'no speed: BMW\'s own'); kmh = 50; await until(car_, 7000, 'read again');
        await use('msport'); await until(() => visible() > 10 && hudOn() && !car_(), 9000, 'M SPORT'); assert.ok(!car_()); await sleep(INTRO_MS + 900);
    }
    // mph and F
    pg = await tap('set:tab:settings'); await tap('set:speed:mph'); pg = await tap('set:temp:f'); shot('4-settings'); assert.ok(/Standard/.test(pg));
    feed('statusEngineTemperature', { temperatureEngineOilDrive: 148, temperatureEngineDrive: 138 });
    await sleep(500);
    assert.ok(t('33') && t('mph') && t('302') && t('\u00b0F'), 'mph and Fahrenheit');
    // covering further down: made again
    pg = await tap('bottom:more'); assert.ok(/\+1/.test(pg), pg);
    await until(() => f.ops('uniform').some((u) => u.name === 'u_bottom' && u.v === '665'), 5000, 'further down');
    await until(() => visible() > 10, 6000, 'on again');
    await sleep(INTRO_MS + 2000);
    // the car's speed no longer read
    kmh = null;
    await until(() => visible() === 0, 6000, 'no speed: BMW\'s own');
    kmh = 50;
    await until(() => visible() > 10, 6000, 'read again');
    await sleep(INTRO_MS + 2000);
    // the car parked, locked, asleep with the head unit, unlocked
    {
        const now = Date.now, up = os.uptime; let gone = 0; Date.now = () => now() + gone * 1000; os.uptime = () => up() + gone;
        const asleep = async (sec) => { kmh = null; await sleep(120); gone += sec; }, playing = () => { const l = Array.from(f.layers.values()).find((x) => /u_gone/.test(x.fs || '')), k = l && f.ops('link').filter((m) => m.ref === l.ref && m.name === 'u_start').slice(-1)[0], v = k && f.ops('value').filter((m) => m.ref === k.value).slice(-1)[0]; return !!v && !!l.visible && Number(v.v) > 0; }, gear = (g, st) => feed('statusGearboxDrive', { statusActualGearDrive: g, statusActualStageDrive: st });
        const back = async () => { kmh = 0; gear('N_OR_P', 'P'); await until(() => visible() > 10 && !playing(), 14000, 'the gauges'); await sleep(INTRO_MS + 1500); };
        await tap('set:tab:start'); await tap('set:start_anim'); kmh = 0; gear('N_OR_P', 'P'); await sleep(1500);
        // asleep before the app saw the speed go (1.9.0 did not play then): BMW's own for a moment, then the start, without any speed
        await asleep(700); let t0 = now(); await until(() => visible() === 0, 400, 'what stood there before the sleep goes'); await until(playing, 3000, 'the start before the speed is read'); const ms = now() - t0; assert.ok(ms < 2600, ms + ' ms'); assert.ok(kmh === null);
        await sleep(300); pg = await frame(); assert.ok(/Starting/.test(pg) && /woke, asleep 12 min, left in P/.test(pg) && /M ANIMATION/.test(pg.replace(/[ |]+/g, ' ')), pg); shot('9-start'); console.log('     (the start ' + ms + ' ms after waking, no speed read)');
        // out of P, still no speed: at once
        t0 = now(); gear('G1', 'D'); await until(() => visible() === 0, 200, 'out of P'); assert.ok(now() - t0 < 80, 'at once'); await sleep(800); assert.strictEqual(visible(), 0); assert.ok(!hudOn());
        await back();
        // the engine turns, still no speed
        await asleep(700); await until(playing, 3000, 'again'); feed('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 3000 }); await until(() => visible() === 0, 500, 'the engine runs, no speed: BMW\'s own'); await back();
        // left in D, or rolling: nothing before the speed
        kmh = 0; gear('G1', 'D'); await sleep(400); await asleep(700); await sleep(1800); assert.strictEqual(visible(), 0, 'left in D: waits for the speed'); await back();
        // STOP on the page while it plays, and with the BC button; it stays off after the next sleep
        await asleep(700); await until(playing, 3000, 'once more'); for (let i = 0; i < 9; i++) feed('statusKombiSelection', { statusActivationInstrumentPackBC: 20 + i % 2 }); await until(() => visible() === 0, 1000, 'the BC button: stopped'); await until(() => f.conns.size === 0, 6000, 'nothing left'); await tap('set:tab:theme'); assert.ok(/Stopped with the BC button/.test(await frame()));
        await asleep(700); await sleep(1500); kmh = 0; await sleep(1200); assert.strictEqual(f.ops('layer').length && f.conns.size, 0, 'and it stays off');
        // the welcome off: only with the speed, the start plays all the same
        await tap('set:tab:start'); await tap('set:welcome'); await tap('act:stop'); await until(playing, 6000, 'START'); await until(() => visible() > 10 && !playing(), 14000, 'gauges'); await sleep(INTRO_MS); await asleep(700); await sleep(1800); assert.strictEqual(visible(), 0, 'welcome off: waits'); kmh = 0; await until(playing, 3000, 'then the start'); await tap('set:welcome'); await tap('set:start_anim'); await until(() => !playing() && visible() > 10, 14000, 'gauges'); await sleep(INTRO_MS + 1500);
        kmh = 50; gear('G3', 'D'); await sleep(600); Date.now = now; os.uptime = up; await sleep(600);
        assert.ok(!hu.settings.get('welcome_try') && hu.settings.get('welcome') === true);
    }
    // 1.13.0: the shutdown animation: STOP, the BC button, the car switched off; the HUD closes with it. BCS NAV waits for the start animation
    {
        const gear = (g, st) => feed('statusGearboxDrive', { statusActualGearDrive: g, statusActualStageDrive: st }), layer = (re) => Array.from(f.layers.values()).find((x) => re.test(x.fs || '')), big = () => { const l = layer(/u_end/); return !!l && !!l.visible && l.w === 1920; };
        const playing = () => { const l = layer(/u_gone/), k = l && f.ops('link').filter((m) => m.ref === l.ref && m.name === 'u_start').slice(-1)[0], v = k && f.ops('value').filter((m) => m.ref === k.value).slice(-1)[0]; return !!v && !!l.visible && Number(v.v) > 0; };
        const steady = async () => { await until(() => visible() > 10 && !playing() && hudOn(), 16000, 'the gauges'); await until(() => { const l = layer(/u_end/); return l && l.visible && l.w < 10; }, 5000, 'the shutdown made ready'); await sleep(300); };
        const shut = async (what, go) => { let c = 0, h = 0, seen = false; const t0 = Date.now(), w = setInterval(() => { const t1 = Date.now(); seen = seen || big(); if (!c && !visible()) c = t1; if (!h && !hudOn()) h = t1; }, 5); await go(); await until(() => c && h, 3000, what); clearInterval(w); assert.ok(seen, what + ': its animation'); assert.ok(c - t0 > 1500 && c - t0 < 2100, what + ': ' + (c - t0) + ' ms'); assert.ok(Math.abs(c - h) < 150, what + ': the HUD with it: ' + (c - h)); };
        kmh = 0; gear('N_OR_P', 'P'); await tap('set:tab:start'); await tap('set:start_anim'); pg = await frame(); assert.ok(/M start and shutdown animation/.test(pg)); await steady();
        await shut('STOP', () => tap('act:stop')); await until(() => f.conns.size === 0, 3000, 'nothing left');
        navHeard.length = 0; await tap('act:stop'); await until(playing, 6000, 'START: the M start'); await until(() => navHeard.some((m) => m.first === true), 3000, 'BCS NAV waits for it').catch((e) => { console.log(JSON.stringify(navHeard.slice(-6))); throw e; }); await steady(); await until(() => navHeard.length && !navHeard[navHeard.length - 1].first && navHeard[navHeard.length - 1].on, 3000, 'and is free after it');
        await shut('the BC button', () => { for (let i = 0; i < 9; i++) feed('statusKombiSelection', { statusActivationInstrumentPackBC: 40 + i % 2 }); }); await tap('act:stop'); await until(playing, 6000, 'START'); await steady();
        // BMW's cluster shuts down: ours in its place, then black; it starts up: the M start
        const V = (v) => { feed('VehicleCondition', { statusConditionVehicle: v }); feed('vehicleConditionNoCrc', { statusConditionVehicle: v }); };
        feed('powerStateDetailed', 'FULL_ON_USER_ON'); V('FAHREN'); await sleep(100); feed('powerStateDetailed', 'GOODBYE_SCREEN'); await sleep(400); assert.ok(visible() > 10 && !big(), 'the head unit\'s own state decides nothing');
        feed('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 3000 }); { const t0 = Date.now(); V('FAHRBEREITSCHAFT_BEENDEN'); await until(big, 600, 'at once'); await until(() => !hudOn(), 2500, 'the HUD closes with it'); assert.ok(Date.now() - t0 > 1500); await sleep(1500); assert.ok(big() && visible() >= 2, 'black over BMW\'s own closing'); V('WOHNEN'); await sleep(300); assert.ok(big()); await until(() => visible() === 0, 9000, 'then gone'); assert.ok(Date.now() - t0 < 11000); }
        await sleep(900); assert.strictEqual(visible(), 0, 'and stays off'); pg = await frame(); assert.ok(/BMW's cluster is closed/.test(pg) && /car state: .*car=FAHRBEREITSCHAFT_BEENDEN .*car=WOHNEN/.test(pg), pg); assert.ok(f.conns.size > 0, 'loaded for the next time'); shot('9-start-power');
        feed('statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 0 }); V('FAHRBEREITSCHAFT_HERSTELLEN'); await until(playing, 5000, 'it starts up again: the M start'); V('FAHREN'); await steady(); assert.ok(!playing(), 'once');
        // 1.35.0: with the doors heard, switched off: the theme stays, though the speed is no longer said, until the driver's door opens; another door is none; nobody in it: the same; the engine again: on it goes
        { const DR = (a, b) => feed('CentralLockingSystemAndPanelStatus', { statusDoorSwitchDRD: a, statusDoorSwitchPSD: b || 'TUER_GESCHLOSSEN', statusDoorSwitchDRDR: 'TUER_GESCHLOSSEN', statusDoorSwitchPSDR: 'TUER_GESCHLOSSEN' }), was = kmh;
          DR('TUER_GESCHLOSSEN'); await sleep(200); V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(300); V('WOHNEN'); kmh = null; await sleep(7500); assert.ok(visible() > 10 && !big(), 'switched off, the door shut: it stays, without a speed'); DR('TUER_GESCHLOSSEN', 'TUER_OFFEN'); await sleep(500); assert.ok(visible() > 10 && !big(), 'the passenger\'s door'); DR('TUER_OFFEN'); await until(big, 600, 'the driver\'s door: the shutdown'); await until(() => visible() === 0, 11000, 'gone');
          DR('TUER_GESCHLOSSEN'); await sleep(600); assert.strictEqual(visible(), 0, 'the door shut from outside: it stays off'); kmh = was; V('FAHRBEREITSCHAFT_HERSTELLEN'); await until(playing, 5000, 'started again'); V('FAHREN'); await steady(); DR('TUER_OFFEN'); await sleep(500); assert.ok(visible() > 10 && !big(), 'the engine on, the door open: no shutdown'); DR('TUER_GESCHLOSSEN');
          V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(400); V('FAHRBEREITSCHAFT_HERSTELLEN'); V('FAHREN'); await sleep(INTRO_MS + 1500); assert.ok(visible() > 10 && !big(), 'off and on again'); DR('TUER_OFFEN'); await sleep(400); assert.ok(!big()); DR('TUER_GESCHLOSSEN'); await steady();
          V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(400); V('WOHNEN'); await sleep(300); assert.ok(!big()); V('STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG'); await until(big, 600, 'nobody in it'); V('FAHRBEREITSCHAFT_HERSTELLEN'); await until(playing, 5000, 'and on'); V('FAHREN'); await steady(); feed('CentralLockingSystemAndPanelStatus', {}); await sleep(100); }
        // switched on again while still black
        V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(2600); assert.ok(big()); V('FAHRBEREITSCHAFT_HERSTELLEN'); await until(playing, 5000, 'and at once from the black'); await steady();
        V('FAHRBEREITSCHAFT_BEENDEN'); await sleep(500); kmh = 9; gear('G1', 'D'); await until(() => !big(), 700, 'it rolls all the same: no black'); await until(() => visible() > 10 && !big(), 5000, 'the gauges'); V('FAHREN'); await sleep(INTRO_MS + 900);
        kmh = 50; await sleep(300); { const t0 = Date.now(); await tap('act:stop'); await until(() => visible() === 0, 900, 'STOP while driving: BMW\'s speedometer at once'); assert.ok(Date.now() - t0 < 900); await tap('act:stop'); await until(() => visible() > 10, 9000, 'START'); }
        await tap('set:start_anim'); await sleep(INTRO_MS + 1500);
        await tap('set:tab:use'); await tap('act:seats'); await sleep(300); pg = await frame(); assert.ok(/LIVE:/.test(pg) && /two photos/.test(pg) && /Belts now: not known/.test(pg), pg); feed('statusBeltContacts2', { statusBeltContactDRD: 'GURT_GESTECKT' }); await sleep(300); pg = await frame(); assert.ok(/front right fastened/.test(pg), pg); shot('10-belts'); await tap('set:tab:theme');
    }
    // standing in P another theme always opens with its start animation, though one has just played
    {
        const playing = () => { const l = Array.from(f.layers.values()).find((x) => /u_gone/.test(x.fs || '')), k = l && f.ops('link').filter((m) => m.ref === l.ref && m.name === 'u_start').slice(-1)[0], v = k && f.ops('value').filter((m) => m.ref === k.value).slice(-1)[0]; return !!v && !!l.visible && Number(v.v) > 0; };
        kmh = 0; feed('statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 'P' }); await tap('set:tab:start'); await tap('set:start_anim'); await tap('set:tab:theme'); await sleep(600);
        await use('mroad'); await until(playing, 6000, 'M ROAD: its start'); await sleep(1500); await use('id7_m'); await until(() => !playing(), 3000, 'closed'); await until(playing, 6000, 'ID7 M: its start'); await until(() => visible() > 10 && !playing(), 14000, 'its gauges'); await sleep(INTRO_MS + 1500);
        await use('msport'); await until(playing, 6000, 'M SPORT: its start'); await until(() => visible() > 10 && !playing(), 14000, 'its gauges'); await tap('set:tab:start'); await tap('set:start_anim'); await tap('set:tab:theme'); await sleep(INTRO_MS + 1500);
    }
    // the license: BCS's word in the updater's state. Three days to go: a reminder, until "Later"; turned off or over: all off, the lock page with the QR code; while driving only once it stands; renewed: back by itself
    {
        const day = (n) => new Date(Date.now() + 8 * 3600000 + n * 86400000).toISOString().slice(0, 10).replace(/-/g, ''), says = (on, n) => ups.forEach((c) => c.write(JSON.stringify({ type: 'state', sources: [{ id: 'f', type: 'https', label: FEED_BASE + '?id=3fa9c21b-0000-4000-8000-000000000000&v=3&vin=WBASAMPLE00E12345', status: 'ok' }], components: [{ id: 'bcs_store', installed: '3.6.1' }, { id: 'bcs-lic-cluster-' + (on ? 'on' : 'off') + '-' + day(n), source: 'f' }] }) + '\n'));
        pg = await frame(); assert.ok(/License \| to \d/.test(pg), 'six months from the first start: ' + pg); assert.ok(!/License ends/.test(pg));
        says(true, 4); await sleep(1300); assert.ok(!/License ends/.test(await frame()));
        says(true, 3); await sleep(1300); pg = await frame(); assert.ok(/License ends in 3 days/.test(pg) && /Show QR/.test(pg), pg); assert.ok(visible() > 10, 'the theme plays on'); shot('14-reminder');
        pg = await tap('lic:qr'); assert.ok(/License renewal/.test(pg) && /3FA9C21B/.test(pg) && /[.]{3}E12345/.test(pg), pg); shot('14-qr'); await tap('lic:back'); pg = await tap('lic:later'); assert.ok(!/License ends/.test(pg), pg);
        says(true, 0); await sleep(1300); assert.ok(visible() > 10, 'the last day still counts');
        kmh = 50; await sleep(400); says(true, -1); await sleep(1500); assert.ok(visible() > 10, 'driving: the gauges stay'); kmh = 0; await until(() => f.conns.size === 0 && !hudOn(), 3000, 'it stands: all off, the HUD too');
        pg = await frame(); assert.ok(/License expired/.test(pg) && /Please contact BCS Team for the license renewal/.test(pg) && /Scan to contact BCS Team/.test(pg), pg); shot('15-expired'); await sleep(900); assert.strictEqual(f.conns.size, 0, 'and stays off');
        assert.deepStrictEqual(disp.pageTargets.map((x) => x.key), ['lic:check'], 'nothing else to press');
        let asked = false; ups.forEach((c) => c.on('data', () => {})); const ear = (c) => c.on('data', (b) => { asked = asked || /"op":"check"/.test(String(b)); }); upd.on('connection', ear); await tap('lic:check'); await until(() => asked, 2000, 'the updater is asked to look'); upd.removeListener('connection', ear); assert.ok(/Checking/.test(await frame()));
        says(true, 180); await until(() => visible() > 10 && hudOn(), 9000, 'renewed: back by itself'); pg = await frame(); assert.ok(/M SPORT/.test(pg) && !/expired/.test(pg), pg);
        says(false, 180); await until(() => f.conns.size === 0, 3000, 'turned off by BCS'); pg = await frame(); assert.ok(/Turned off by BCS/.test(pg) && /Deactivated/.test(pg), pg); shot('16-off');
        assert.strictEqual(JSON.parse(fs.readFileSync(S('data/license.json'), 'utf8')).off, true, 'kept over a restart'); says(true, 180); await until(() => visible() > 10, 9000, 'and on again'); await sleep(INTRO_MS + 500);
    }
    // the Store locked: this app too
    lockNow(true);
    await until(() => f.conns.size === 0, 2000, 'locked: gone from the cluster at once');
    pg = await frame(); assert.ok(/Locked by BCS/.test(pg)); shot('5-lock');
    await sleep(600); assert.strictEqual(f.conns.size, 0, 'and stays gone');
    lockNow(false);
    await until(() => visible() > 10, 6000, 'unlocked with the Store');
    // off
    await frame(); await tap('set:tab:theme'); await tap('act:start');
    await until(() => visible() === 0, 3000, 'STOP'); if (hudOn()) await tap('set:hud');
    await until(() => f.conns.size === 0, 6000, 'off: nothing left in the cluster');
    clearInterval(speed);
    console.log('ok   the app: disclaimer, START / STOP, PRESS TO REV, what is active, no flash, driving, modes, BC button, units, stale speed, BCS lock, off');
    process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
