#!/usr/bin/env node
'use strict';
/**
 * BCS MGU Simulator - iDrive 7 / iDrive 8 head unit (CID), instrument cluster (Kombi) and HUD on a PC.
 *
 *   node tools/mgu-sim/sim.js [--port 8790] [--lan] [--no-mock]      then open http://localhost:8790
 *
 * Kit apps (BCS TUBE, RideTube, JustAnotherPU's mgu-apps, any app on the MGU app kit) run for real: their own code,
 * through the repo's head-unit stub, against a fake GPU renderer whose frames the browser shows. Apps come from this
 * repository (built here with kit/tools/build.py), from a package file (.tgz / .mgu) or from an MGU Store catalog.
 * Vehicle signals, the iDrive controller and touch are the simulator's. The Kombi and HUD are drawn in the browser;
 * web prototypes (a cluster or HUD design as a page) can be loaded into any display. See README.md.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const { fork, execFile } = require('child_process');
const { importPackage } = require('./package');
const { startMockTube } = require('./mock-tube');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const PORT = Number(opt('--port', process.env.PORT || 8790));
const HOST = args.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const MOCK = !args.includes('--no-mock');
const SIM = __dirname, REPO = path.resolve(SIM, '..', '..');
const WORK = path.join(SIM, '.sim');                 // imported apps, app data, catalogs (gitignored)
fs.mkdirSync(path.join(WORK, 'apps'), { recursive: true });
fs.mkdirSync(path.join(WORK, 'data'), { recursive: true });

/* The cars. Screen sizes as the kit and mgu-render have them (id7|id8/kit/runtime/display.js HMI7 / HMI8). */
const PROFILES = {
    ID7: {
        name: 'iDrive 7 (MGU)', hmi: 'ID7',
        cid: { screen: { w: 1920, h: 720 }, area: { x: 0, y: 0, w: 1920, h: 720 }, inch: 10.25 },
        kombi: { w: 1920, h: 720, inch: 12.3, style: 'id7' },
        hud: { w: 1200, h: 400 },
        stub: path.join(REPO, 'id7', 'kit', 'tools', 'hu-stub.js'),
    },
    ID8: {
        name: 'iDrive 8 (MGU22, curved display)', hmi: 'ID8',
        cid: { screen: { w: 2880, h: 960 }, area: { x: 0, y: 76, w: 2880, h: 764 }, inch: 14.9 },
        kombi: { w: 1920, h: 720, inch: 12.3, style: 'id8' },
        hud: { w: 1200, h: 400 },
        stub: path.join(REPO, 'id8', 'kit', 'tools', 'hu-stub.js'),
    },
};
const DEFAULT_CATALOGS = [
    { name: 'BCS Apps - iDrive 7', url: 'https://github.com/bcs-asia/bcs-apps/releases/download/id7/catalog.json' },
    { name: 'BCS Apps - iDrive 8', url: 'https://github.com/bcs-asia/bcs-apps/releases/download/id8/catalog.json' },
    { name: 'JustAnotherPU mgu-apps', url: 'https://github.com/JustAnotherPU/mgu-apps/releases/download/catalog/catalog.json' },
    { name: 'JustAnotherPU RideTube', url: 'https://github.com/JustAnotherPU/ridetube/releases/download/catalog/catalog.json' },
];
const CAT_FILE = path.join(WORK, 'catalogs.json');
const catalogs = () => { try { return JSON.parse(fs.readFileSync(CAT_FILE, 'utf8')); } catch (e) { return DEFAULT_CATALOGS.slice(); } };

/* ---------------- state and the browser's event stream ---------------- */
const S = {
    car: 'ID7',
    app: null,             // { key, id, title, version, hmi, stage, source }
    proc: null,
    spec: null, settings: {}, screens: [], renderer: null, claims: [], focus: null,
    frame: null,           // the last frame event (sent to a browser that connects)
    knob: 0,
    vehicle: { speed: 0, rpm: 750, gear: 'P', gLong: 0, gLat: 0, coolant: 90, oil: 95, torque: 0, battery: 85 },
    logs: [],
};
const clients = new Set();
function emit(type, data) {
    const s = 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n';
    clients.forEach((res) => { try { res.write(s); } catch (e) {} });
}
function log(l, s, src) {
    const e = { t: Date.now(), l, s: String(s), src: src || 'sim' };
    S.logs.push(e); if (S.logs.length > 400) S.logs.shift();
    emit('log', e);
    if (l === 'error' || process.env.SIM_VERBOSE) console.log('[' + e.src + '] ' + l + ': ' + e.s);
}
function stateOut() {
    return {
        car: S.car, profile: profileOut(S.car), profiles: Object.keys(PROFILES).map((k) => ({ key: k, name: PROFILES[k].name })),
        app: S.app && { key: S.app.key, id: S.app.id, title: S.app.title, version: S.app.version, hmi: S.app.hmi, source: S.app.source },
        running: !!S.proc, spec: S.spec, settings: S.settings, screens: S.screens, renderer: S.renderer, claims: S.claims, focus: S.focus, mock: MOCK,
    };
}
const profileOut = (k) => { const p = PROFILES[k]; return { key: k, name: p.name, hmi: p.hmi, cid: p.cid, kombi: p.kombi, hud: p.hud }; };
const pushState = () => emit('state', stateOut());

/* ---------------- the mock BCS TUBE service ---------------- */
const MOCK_SOCK = path.join(os.tmpdir(), 'bcs-sim-tube-' + process.pid + '.sock');
const mock = MOCK ? startMockTube(MOCK_SOCK, { info: (s) => log('info', s), warn: (s) => log('warn', s) }) : null;

/* ---------------- apps ---------------- */
/** the apps of this repository: <car folder>/apps/<name>/app.json */
function repoApps() {
    const out = [];
    for (const car of ['id7', 'id8']) {
        const dir = path.join(REPO, car, 'apps');
        if (!fs.existsSync(dir)) continue;
        for (const n of fs.readdirSync(dir)) {
            const f = path.join(dir, n, 'app.json');
            if (!fs.existsSync(f)) continue;
            try {
                const a = JSON.parse(fs.readFileSync(f, 'utf8'));
                out.push({ key: 'repo:' + car + '/' + n, folder: n, car, hmi: car.toUpperCase(), id: a.id, title: a.title, version: a.version, source: 'this repository (' + car + '/apps/' + n + ')' });
            } catch (e) {}
        }
    }
    return out;
}
function importedApps() {
    const dir = path.join(WORK, 'apps');
    return fs.readdirSync(dir).map((n) => {
        try { const m = JSON.parse(fs.readFileSync(path.join(dir, n, 'sim.json'), 'utf8')); return Object.assign(m, { key: 'pkg:' + n, stage: path.join(dir, n) }); } catch (e) { return null; }
    }).filter(Boolean);
}
const allApps = () => repoApps().concat(importedApps());

/** python3 kit/tools/build.py [--hmi ID8] <folder> in id7/ or id8/ -> the built stage dist/<id> */
function buildRepoApp(a) {
    const root = path.join(REPO, a.car);
    const sdk = path.join(root, 'oap-sdk');
    if (!fs.existsSync(path.join(sdk, 'index.js'))) {
        // as the release workflow: BMW's SDK is the car's; build.py wants the folder
        fs.mkdirSync(sdk, { recursive: true });
        fs.writeFileSync(path.join(sdk, 'index.js'), 'module.exports = {}; // placeholder (BCS MGU Simulator)\n');
        fs.writeFileSync(path.join(sdk, 'package.json'), '{"name":"oap-sdk","version":"0.0.0-placeholder"}\n');
    }
    const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const argv = ['kit/tools/build.py'].concat(a.hmi === 'ID8' ? ['--hmi', 'ID8'] : [], [a.folder]);
    log('info', 'building ' + a.car + '/apps/' + a.folder + ': ' + py + ' ' + argv.join(' '));
    return new Promise((resolve, reject) => {
        execFile(py, argv, { cwd: root, maxBuffer: 16 << 20, env: Object.assign({}, process.env, { SOURCE_DATE_EPOCH: process.env.SOURCE_DATE_EPOCH || '0' }) }, (err, out, errOut) => {
            String(out || '').split('\n').filter(Boolean).forEach((l) => log('info', l, 'build'));
            String(errOut || '').split('\n').filter(Boolean).forEach((l) => log('warn', l, 'build'));
            if (err) return reject(new Error('build failed: ' + (errOut || err.message).toString().split('\n').filter(Boolean).slice(-1)[0]));
            const id = (/^(\S+) [\d.]+:/m.exec(out) || [])[1] || a.id;
            const stage = path.join(root, 'dist', id);
            if (!fs.existsSync(path.join(stage, 'source', 'javascript', 'app.js'))) return reject(new Error('built, but ' + stage + ' has no source/javascript/app.js'));
            resolve(stage);
        });
    });
}

function stopApp() {
    if (S.proc) { const p = S.proc; S.proc = null; try { p.kill(); } catch (e) {} }
    Object.assign(S, { spec: null, settings: {}, screens: [], renderer: null, claims: [], focus: null, frame: null });
    emit('frame', { hidden: true });
}

async function launch(key) {
    const a = allApps().find((x) => x.key === key);
    if (!a) throw new Error('no app ' + key);
    stopApp();
    S.app = Object.assign({}, a);
    pushState();
    let stage = a.stage;
    if (key.startsWith('repo:')) stage = await buildRepoApp(a);
    S.app.stage = stage;
    if (a.hmi && a.hmi !== S.car) log('warn', a.title + ' is built for ' + a.hmi + ' and the simulator shows ' + S.car + ': it would not install on this car. Switch the car to see it as on its own head unit.');
    const prof = PROFILES[S.car];
    const dataDir = path.join(WORK, 'data', S.car + '-' + (a.id || 'app'));
    fs.mkdirSync(dataDir, { recursive: true });
    const env = Object.assign({}, process.env, {
        SIM_PROFILE: JSON.stringify({ hmi: prof.hmi, screen: prof.cid.screen, area: prof.cid.area }),
        MGU_RT_SPLASH_MS: process.env.MGU_RT_SPLASH_MS || '1200',
    });
    if (mock) env.MGU_YT_SOCKET = MOCK_SOCK;
    delete env.MGU_RENDERER;
    // the app's own stub: the one of its head unit (its kit's IPC); this car's when it has none
    const stub = PROFILES[a.hmi] ? PROFILES[a.hmi].stub : prof.stub;
    const p = fork(path.join(SIM, 'app-host.js'), [stub, stage, dataDir], { env, cwd: stage, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
    S.proc = p;
    p.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('info', l, 'app')));
    p.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('error', l, 'app')));
    p.on('message', (m) => onApp(p, m));
    p.on('exit', (code, sig) => {
        if (S.proc !== p) return;
        S.proc = null;
        log(code ? 'error' : 'info', 'app stopped (' + (sig || 'exit ' + code) + ')');
        pushState();
    });
    log('info', 'started ' + a.title + ' ' + (a.version || '') + ' on the ' + prof.name + ' simulator');
    pushState();
    return stateOut();
}

function onApp(p, m) {
    if (S.proc !== p) return;
    switch (m.t) {
    case 'frame': S.frame = m; emit('frame', m); break;
    case 'log': log(m.l, m.s, 'app'); break;
    case 'spec': S.spec = m.spec; S.settings = m.values || {}; pushState(); break;
    case 'settings': S.settings = m.values || {}; emit('settings', S.settings); break;
    case 'screens': S.screens = m.stack || []; pushState(); break;
    case 'renderer': S.renderer = m; emit('renderer', m); break;
    case 'claims': S.claims = m.rects || []; emit('claims', S.claims); break;
    case 'focus': S.focus = m.id; emit('focus', m.id); break;
    case 'note': log('info', m.s, 'hmi'); break;
    case 'soft': break;              // (the HMI's own image before the renderer is up: the renderer path is shown)
    case 'loaded': break;
    default: break;
    }
}

/* vehicle signals to the app: raw SOME/IP values (scaling as the stub's / car.js), 20 a second */
const SCALE = { rpm: { factor: 0.25, offset: 0 }, speed: { factor: 0.015625, offset: 0 }, accel: { factor: 0.002, offset: -65 }, temp: { factor: 1, offset: -48 }, torque: { factor: 0.5, offset: -1023.5 } };
setInterval(() => {
    if (!S.proc || !S.proc.connected) return;
    const v = S.vehicle, sc = Object.assign({}, SCALE, (S.spec && S.spec.config && S.spec.config.scaling) || {});
    const raw = (k, x) => Math.round((x - (sc[k].offset || 0)) / sc[k].factor);
    const gear = v.gear === 'P' || v.gear === 'N' ? 'N_OR_P' : v.gear === 'R' ? 'R' : 'G' + String(v.gear).replace(/^[DM]/, '');
    const feed = (iface, field, value) => S.proc.send({ t: 'simfeed', iface, field, value });
    feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: raw('rpm', v.rpm) });
    feed('de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2', { speedVehicleCentreOfGravity: raw('speed', v.speed) });
    feed('de.bmw.infotainment.vehicle.CDS2', 'statusLongitudinalAccelerationMassCenter', { longitudinalAccelerationCentreOfGravity: raw('accel', v.gLong * 9.80665) });
    feed('de.bmw.infotainment.vehicle.CDS2', 'statusLateralAccelerationMassCenter', { lateralAccelerationCentreOfGravity: raw('accel', v.gLat * 9.80665) });
    feed('de.bmw.infotainment.vehicle.CDS', 'statusEngineTemperature', { temperatureEngineDrive: raw('temp', v.coolant), temperatureEngineOilDrive: raw('temp', v.oil) });
    feed('de.bmw.infrastructure.VehicleInformation', 'statusGearboxDrive', { statusActualGearDrive: gear, statusActualStageDrive: /^D/.test(v.gear) ? 'D' : String(v.gear) });
    feed('de.bmw.infotainment.drivingexcitement.FES', 'statusActualValueTorque2', { actualValueTorqueCrankshaft: raw('torque', v.torque) });
    feed('de.bmw.infotainment.vehicle.CDS', 'statusBattery2', { conditionBatteryChargingCondition: Math.max(1, Math.min(100, Math.round(v.battery))) });
}, 50);

/* ---------------- catalogs (MGU Store sources) ---------------- */
function get(url, max, depth) {
    return new Promise((resolve, reject) => {
        if ((depth || 0) > 6) return reject(new Error('too many redirects'));
        const mod = url.startsWith('https:') ? https : http;
        const req = mod.get(url, { headers: { 'User-Agent': 'bcs-mgu-sim' } }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(get(new URL(res.headers.location, url).toString(), max, (depth || 0) + 1)); }
            if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode + ' for ' + url)); }
            const parts = []; let n = 0;
            res.on('data', (d) => { n += d.length; if (n > (max || 64 << 20)) { req.destroy(); reject(new Error('too large')); } else parts.push(d); });
            res.on('end', () => resolve(Buffer.concat(parts)));
        });
        req.on('error', reject);
        req.setTimeout(60000, () => req.destroy(new Error('timed out')));
    });
}
async function readCatalog(url) {
    const c = JSON.parse((await get(url, 4 << 20)).toString('utf8'));
    const comps = Array.isArray(c.components) ? c.components : Array.isArray(c.apps) ? c.apps : Array.isArray(c) ? c : [];
    return comps.map((x) => ({
        id: x.id, title: x.title || x.id, version: x.version, kind: x.kind || 'app', description: x.description || '', hmi: x.mguHmi || null,
        url: x.artifact && x.artifact.url ? new URL(x.artifact.url, url).toString() : x.url || null,
        sha256: x.artifact && x.artifact.sha256 || null,
        icon: x.icon ? new URL(x.icon, url).toString() : null,
    }));
}
function saveImported(buf, name, source) {
    const tmp = path.join(WORK, 'apps', '.incoming-' + process.pid);
    const r = importPackage(buf, tmp, name);
    const dir = path.join(WORK, 'apps', (r.id + '@' + r.version).replace(/[^\w.@-]/g, '_'));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(tmp, dir);
    const meta = { id: r.id, title: r.title || r.id, version: r.version, hmi: r.hmi, source };
    fs.writeFileSync(path.join(dir, 'sim.json'), JSON.stringify(meta, null, 2));
    log('info', 'imported ' + meta.title + ' ' + meta.version + ' (' + meta.hmi + ') from ' + source);
    return Object.assign(meta, { key: 'pkg:' + path.basename(dir) });
}

/* ---------------- input ---------------- */
// FrontCCU: tilt deflection values as the stub's DEFL (1 N, 4 E, 7 S, 10 W); press 1
const TILT = { n: 1, e: 4, s: 7, w: 10 };
function ccu(action) {
    if (!S.proc) return;
    const send = (ev) => S.proc.send({ t: 'simccu', ev });
    if (action === 'left' || action === 'right') { S.knob = (S.knob + (action === 'right' ? 1 : -1)) & 0xffff; send({ knob: S.knob, pb: 0, df: 0 }); }
    else if (action === 'press') { send({ knob: S.knob, pb: 1, df: 0 }); setTimeout(() => send({ knob: S.knob, pb: 0, df: 0 }), 120); }
    else if (action === 'longpress') { send({ knob: S.knob, pb: 2, df: 0 }); setTimeout(() => send({ knob: S.knob, pb: 0, df: 0 }), 900); }
    else if (TILT[action]) { send({ knob: S.knob, pb: 0, df: TILT[action] }); setTimeout(() => send({ knob: S.knob, pb: 0, df: 0 }), 120); }
}
function input(m) {
    if (m.type === 'vehicle') { Object.assign(S.vehicle, m.v || {}); return; }
    if (!S.proc) return;
    if (m.type === 'touch') S.proc.send({ t: 'simtouch', phase: m.phase, x: m.x, y: m.y });
    else if (m.type === 'ccu') ccu(m.action);
    else if (m.type === 'hmi') {
        if (m.a === 'back') {
            // BACK: to the app while it holds the controller (as a west tilt there), else the HMI's back
            if (S.renderer && S.renderer.grab) ccu('w'); else S.proc.send({ t: 'hmi', a: 'back' });
        } else S.proc.send({ t: 'hmi', a: m.a, screen: m.screen });
    } else if (m.type === 'set') S.proc.send({ t: 'set', k: m.k, v: m.v });
    else if (m.type === 'click') S.proc.send({ t: 'click', id: m.id });
    else if (m.type === 'feed') S.proc.send({ t: 'simfeed', iface: m.iface, field: m.field, value: m.value });
}

/* ---------------- HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
function body(req, max) {
    return new Promise((resolve, reject) => {
        const parts = []; let n = 0;
        req.on('data', (d) => { n += d.length; if (n > (max || 1 << 20)) { reject(new Error('too large')); req.destroy(); } else parts.push(d); });
        req.on('end', () => resolve(Buffer.concat(parts)));
        req.on('error', reject);
    });
}
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try {
        if (u.pathname === '/api/events') {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
            res.write('retry: 1500\n\n');
            clients.add(res);
            req.on('close', () => clients.delete(res));
            res.write('event: state\ndata: ' + JSON.stringify(stateOut()) + '\n\n');
            res.write('event: logs\ndata: ' + JSON.stringify(S.logs.slice(-150)) + '\n\n');
            if (S.frame) res.write('event: frame\ndata: ' + JSON.stringify(S.frame) + '\n\n');
            return;
        }
        if (u.pathname === '/api/state') return json(res, 200, stateOut());
        if (u.pathname === '/api/apps') return json(res, 200, { apps: allApps().map((a) => { const o = Object.assign({}, a); delete o.stage; return o; }), catalogs: catalogs() });
        if (req.method === 'POST') {
            if (u.pathname === '/api/import') {
                const buf = await body(req, 256 << 20);
                return json(res, 200, { app: saveImported(buf, u.searchParams.get('name') || 'package', 'file ' + (u.searchParams.get('name') || '')) });
            }
            const m = JSON.parse((await body(req)).toString('utf8') || '{}');
            if (u.pathname === '/api/input') { input(m); return json(res, 200, { ok: true }); }
            if (u.pathname === '/api/car') {
                if (!PROFILES[m.car]) throw new Error('no car ' + m.car);
                // the app goes on in the other car only when it is built for it (an ID7 app does not install on an ID8)
                const keep = S.app && S.proc && (!S.app.hmi || S.app.hmi === m.car) ? S.app.key : null;
                stopApp(); if (!keep) S.app = null; S.car = m.car; pushState();
                if (keep) await launch(keep);
                return json(res, 200, stateOut());
            }
            if (u.pathname === '/api/launch') return json(res, 200, await launch(m.key));
            if (u.pathname === '/api/stop') { stopApp(); S.app = null; pushState(); return json(res, 200, stateOut()); }
            if (u.pathname === '/api/catalog') return json(res, 200, { items: await readCatalog(m.url) });
            if (u.pathname === '/api/catalogs') {
                const list = (Array.isArray(m.list) ? m.list : []).filter((c) => c && /^https?:\/\//.test(c.url)).map((c) => ({ name: String(c.name || c.url).slice(0, 80), url: c.url }));
                fs.writeFileSync(CAT_FILE, JSON.stringify(list, null, 2));
                return json(res, 200, { catalogs: list });
            }
            if (u.pathname === '/api/install') {
                log('info', 'downloading ' + m.url);
                const buf = await get(m.url, 256 << 20);
                if (m.sha256) {
                    const h = require('crypto').createHash('sha256').update(buf).digest('hex');
                    if (h !== m.sha256) throw new Error('sha256 mismatch: the catalog says ' + m.sha256 + ', the download is ' + h);
                }
                const app = saveImported(buf, path.basename(new URL(m.url).pathname), m.catalog || m.url);
                return json(res, 200, { app });
            }
            if (u.pathname === '/api/remove') {
                const a = importedApps().find((x) => x.key === m.key);
                if (a) { if (S.app && S.app.key === a.key) { stopApp(); S.app = null; } fs.rmSync(a.stage, { recursive: true, force: true }); }
                pushState();
                return json(res, 200, { ok: true });
            }
            return json(res, 404, { error: 'no such call' });
        }
        // static files
        let f = u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname);
        const file = path.join(SIM, 'public', path.normalize(f).replace(/^([/\\])+/, ''));
        if (!file.startsWith(path.join(SIM, 'public')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        fs.createReadStream(file).pipe(res);
    } catch (e) {
        log('error', e.message);
        json(res, 500, { error: e.message });
    }
});
setInterval(() => clients.forEach((res) => { try { res.write(': ping\n\n'); } catch (e) {} }), 15000);

server.listen(PORT, HOST, () => {
    console.log('BCS MGU Simulator: http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT + '/' + (HOST === '0.0.0.0' ? '  (also on this computer\'s network address)' : ''));
    console.log('  apps in this repository: ' + repoApps().map((a) => a.car + '/' + a.folder).join(', '));
    if (mock) console.log('  mock BCS TUBE service on (--no-mock to leave it off)');
});
const bye = () => { stopApp(); if (mock) mock.close(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);

module.exports = { PROFILES };
