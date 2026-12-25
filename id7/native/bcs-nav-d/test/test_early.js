// SPDX-License-Identifier: GPL-3.0-or-later
// BCS NAV 1.8.34: the sides before the app is there: early.js (with the app's own right.js) against a fake car, and bcs-nav-d's handover
'use strict';
const assert = require('assert'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const cj = require('../component.json');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'early-')), F = (n) => path.join(dir, n);
// the files as they lie on the car
fs.mkdirSync(F('app'));
cj.files.filter((f) => /^(early\.js|app\/)/.test(f.path)).forEach((f) => fs.writeFileSync(F(f.path), fs.readFileSync(path.join(__dirname, '..', f.from))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, what) => { const e = Date.now() + ms; while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } };

const VALUES = { statusCarSpeed2: { speedVehicleCentreOfGravity: 3200 }, statusEngineSpeed2: { actualValueRPMEngineCrankshaft: 8000 },
    statusActualValueTorque2: { actualValueTorqueCrankshaft: 2447 }, statusEngineTemperature: { temperatureEngineOilDrive: 138, temperatureEngineDrive: 136 },
    statusGearboxDrive: { statusActualStageDrive: 'D', statusActualGearDrive: 'G3' }, statusFESVehicleDynamicSwitchHMI: { actualValueModeDrivingExperience: 1 } };
let calls = 0, methods = 0;
const someip = { buildProxy: (cfg, inst) => { calls++; assert.ok(cfg.instances[inst] !== undefined, cfg.name + ' ' + inst); return Promise.resolve({
    init: () => /TPMS/.test(cfg.name) ? Promise.reject(new Error('refused')) : Promise.resolve(), subscribeToAvailability: (fn) => { fn(true); }, isAvailable: () => true, callMethod: () => { methods++; }, setValue: () => { methods++; },
    subscribe: (s) => { if (VALUES[s.name]) setInterval(() => s.onReceive(VALUES[s.name]), 40).unref(); return Promise.resolve(); }, getValue: (f) => VALUES[f] ? Promise.resolve(VALUES[f]) : Promise.reject(new Error('none')) }); } };
const convert = (all, name) => { if (/CDS2$/.test(name)) throw new Error('no such interface');
    const fields = {}; Object.keys(VALUES).concat('playerMetadata', 'currentItemMetadata', 'statusTyrePressure').forEach((f) => { fields[f] = { getter: { id: 1 } }; });
    return { name: name, instances: { [/HmiMediaState/.test(name) ? 'HMI_CID' : /MediaPlayer/.test(name) ? 'CarPlayMedia' : 'main']: 1 }, fields: fields, events: {} }; };

(async () => {
    Object.assign(process.env, { BCS_CLUSTER_SOCK: F('ctl.sock'), BCS_CLUSTER_STATE: F('state'), BCS_CLUSTER_LAYOUT: F('none'), BCS_CLUSTER_CR: F('no-render.sock'), BCS_CLUSTER_VIDEO: F('v'), BCS_CLUSTER_CARD: F('c'),
        BCS_CLUSTER_MAP_CARD: F('m'), BCS_CLUSTER_WANT: F('w'), BCS_CLUSTER_MAP_STATUS: F('s'), BCS_CLUSTER_GROUP: 'nogroup-x' });
    fs.mkdirSync(F('state'));
    fs.writeFileSync(F('state/open'), '1');
    fs.writeFileSync(F('state/side.json'), JSON.stringify({ page: 'power', unit: 'km/h', max: 260, pm: 600 }));
    const { Service, OPTS } = require('../clusterd.js'), svc = new Service(Object.assign({}, OPTS, { appSettleMs: 600 }));
    const took = []; const take = svc.vit.take.bind(svc.vit); svc.vit.take = (m, t) => { took.push(m); take(m, t); };
    const real = svc.statusOf.bind(svc); let full = 'off'; svc.statusOf = () => Object.assign(real(), { full: full, quiet: false });
    svc.start();
    assert.strictEqual(svc.vit.first, 'power', 'the last drive\'s page made ahead');
    const E = require(F('early.js'));
    let ended = 0;
    E.start({ app: F('app'), sock: F('ctl.sock'), liveMs: 60000, signals: E.signalsOf(someip, {}, convert), end: () => { ended++; } });
    await sleep(900);
    assert.ok(!took.length && calls > 5, 'no map on the cluster yet: nothing sent, the car already listened to');
    full = 'live'; svc.push(true);
    await until(() => took.length && took[took.length - 1].right.hp > 0 && took[took.length - 1].gear === 'D3', 2000, 'the values early');
    const v = took[took.length - 1];
    assert.ok(took[0].kmh > 0, 'the first already with its speed');
    assert.deepStrictEqual([v.early, v.kmh, v.max, v.mode, v.right.page, v.right.pm, v.right.rpm, v.right.oil], [true, 51, 260, 'SPORT', 'power', 600, 2000, 90]);
    // the app comes: first empty, then with its values
    const app = net.connect(F('ctl.sock')); app.on('data', () => {}); app.on('error', () => {});
    let kmh = null; const feed = setInterval(() => app.write(JSON.stringify({ cmd: 'vitals', kmh: kmh, unit: 'km/h', max: 260, gear: '', mode: '', right: { page: 'power', hp: null, rpm: null, pm: 600 } }) + '\n'), 50);
    let n = took.length; await sleep(2600);
    assert.ok(took.length > n && took.slice(n).every((m) => m.early), 'the app has nothing yet: what shows stays');
    kmh = 51; n = took.length; await sleep(300);
    assert.ok(took.slice(n).every((m) => m.early) && !ended, 'its other values a moment more');
    await until(() => ended === 1, 2000, 'the app there: early ends');
    n = took.length; await sleep(300);
    assert.ok(took.length > n && took.slice(n).every((m) => !m.early) && real().app === 1 && real().boot.by === 'early', 'the app\'s from here on');
    // the page the driver chooses: kept for the next start
    clearInterval(feed);
    app.write(JSON.stringify({ cmd: 'vitals', kmh: 3, unit: 'mph', max: 160, right: { page: 'media', title: 'x' } }) + '\n');
    await until(() => JSON.parse(fs.readFileSync(F('state/side.json'))).page === 'media', 1000, 'kept');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(F('state/side.json'))), { page: 'media', unit: 'mph', max: 160, pm: 600 });
    assert.strictEqual(methods, 0, 'nothing sent to the car');
    console.log('ok   early: the sides from the car itself until the app is there, then the app\'s without a gap; nothing sent to the car');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
