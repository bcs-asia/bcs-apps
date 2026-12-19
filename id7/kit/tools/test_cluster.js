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
const { ClusterScene, HOLD_MS, INTRO_MS, mapPart, fit, fonts, clock } = require(path.join(A, 'scene'));
const { FEED_BASE } = require(path.join(A, 'store_lock'));
const fake = require(path.join(ROOT, 'tools', 'cluster_preview', 'fake_render'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const e = Date.now() + (ms || 4000); while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-cluster-')), S = (n) => path.join(dir, n);
const VAL = { fresh: true, moving: false, speed: 0, speedUnit: 'km/h', gear: 'P', mode: 'comfort', rpm: 750, oilC: 90, coolantC: 88, gearboxC: 70, kw: 5, oil: 90, coolant: 88, gearbox: 70, tempUnit: '\u00b0C', power: 7, powerUnit: 'PS', gLat: 0, gLong: 0, gOk: true, peak: 0 };
const NAV = { live: true, msg: '', sub: '', card: null }, MEDIA = { title: 'Song', artist: 'Band', plain: true, pos: 5, dur: 60, art: null };
const QUIET = { info() {}, warn(m) { throw new Error(m); } };

(async () => {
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
        const src = fs.readFileSync(path.join(A, 'data.js'), 'utf8') + fs.readFileSync(path.join(A, 'main.js'), 'utf8');
        assert.ok(!/signals\.(set|call|proxy)|setValue\(|callMethod/.test(src), 'nothing is ever sent to the car');
        const app = JSON.parse(fs.readFileSync(path.join(A, 'app.json')));
        Object.keys(app.signals).forEach((i) => Object.keys(app.signals[i]).forEach((f) => { if (f[0] !== '_') assert.ok(/^[rs]+$/.test(app.signals[i][f]), i + '.' + f + ': read only'); }));
    }
    console.log('ok   the car: speed, g, gear, modes, units, BC button; only listens');

    /* ---------- when it is ours ---------- */
    {
        const s = M.clean(() => undefined), base = { s: s, agreed: true, locked: false, fresh: true, moving: false, stillMs: 0, gear: 'P', mode: 'comfort' };
        const is = (o, so) => { const r = M.decide(Object.assign({}, base, o, { s: Object.assign({}, s, so) })); return [r.show, r.now, r.why]; };
        assert.strictEqual(s.driving, false, 'parked only until I choose');
        assert.deepStrictEqual(is({}), [true, false, '']);
        assert.deepStrictEqual(is({ moving: true, gear: 'D2' }), [false, false, 'Parked only']);
        assert.deepStrictEqual(is({ gear: 'D', stillMs: 3000 }), [false, false, 'Parked only'], 'a traffic light');
        assert.strictEqual(is({ gear: '', stillMs: 20000 })[0], true, 'still for long, the gear not known');
        assert.strictEqual(is({ moving: true, gear: 'D2' }, { driving: true })[0], true);
        assert.deepStrictEqual(is({ locked: true }, { driving: true }), [false, true, 'Locked by BCS'], 'at once');
        assert.deepStrictEqual(is({ fresh: false }, { driving: true }).slice(0, 2), [false, true], 'no speed: BMW\'s own at once');
        assert.deepStrictEqual(is({ agreed: false }).slice(0, 2), [false, true]);
        assert.strictEqual(is({ mode: 'sport' }, { sport: false })[2], 'Off in SPORT');
        assert.strictEqual(is({ mode: null }, { sport: false })[0], true);
        assert.strictEqual(M.clean((k) => ({ theme: 'x', redline: 99999, speed: 'knots' })[k]).theme, 'sport');
        assert.strictEqual(M.clean((k) => ({ redline: 7130 })[k]).redline, 7250);
    }
    assert.deepStrictEqual(mapPart(T.LEFT, 'map:1088x480'), { src_x: 212, src_y: 0, src_w: 664, src_h: 480 });
    assert.ok(fonts().text.measure(fit(fonts().text, 'A very long title '.repeat(8), 44, 500), 44).width <= 500);
    assert.strictEqual(clock(3725), '1:02:05');
    {
        const { Lock } = require(path.join(A, 'bcs_lock')), l = new Lock({ dir: dir });
        l.applyFeed([{ id: 'bcs-remote-lock' }]); assert.ok(l.wanted() && new Lock({ dir: dir }).wanted(), 'the lock is kept (Node 8 too)');
        l.applyFeed([]); assert.ok(!l.wanted());
    }
    console.log('ok   when it shows: parked, driving, modes, lock, stale speed');

    /* ---------- the scene ---------- */
    const make = (sock, o) => new ClusterScene(Object.assign({ theme: 'sport', page: 'nav', redline: 7000, shift: 6700, socket: sock, log: QUIET }, o));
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
        const anims = f.ops('animate');
        await sleep(30);
        const first = f.ops('animate').find((m) => m.ref === rev);
        assert.ok(first && first.keys === '0:0 1300:1' && first.interp === 'ease_out');
        assert.ok(f.ops('animate').find((m) => m.ref === s.V.rpm.ref).keys.indexOf('980:1') > 0, 'parked: the rev counter sweeps');
        assert.ok(!f.ops('host').length, 'the map stays where it was until its place is covered');
        const n = f.log.length;
        await sleep(500);
        assert.ok(f.log.length - n <= 1, 'nothing sent while it runs: ' + (f.log.length - n));
        await until(() => s.state === 'shown', 3000, 'shown');
        assert.ok(f.ops('host').some((h) => h.target === 'map' && h.w === 560), 'the map in our left side');
        assert.ok(anims);
        // the dead man's hold: started again in time, for every number
        const t0 = f.now();
        await sleep(3300);
        const p = f.log.filter((e) => e.t >= t0 && e.m && e.m.op === 'animate');
        assert.ok(p.filter((e) => e.m.ref === live).length >= 2 && p.every((e) => e.m.ref !== live || e.m.keys.indexOf(HOLD_MS + ':1') > 0));
        assert.ok(p.filter((e) => e.m.ref === s.L.speed.ref).every((e) => /:0,0,0,0$/.test(e.m.keys)), 'stuck: the speed goes');
        // idle: what it costs the link
        const bytes = f.log.filter((e) => e.t >= t0).reduce((a, e) => a + (e.m ? JSON.stringify(e.m).length : e.px.length), 0) / 3.3;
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
        // and again, then the normal way off
        s.show(true);
        await until(() => s.state === 'shown', 5000, 'again');
        s.show(false);
        assert.strictEqual(s.state, 'closing');
        await until(() => s.state === 'ready', 2000, 'closed');
        // the renderer restarts: all again by itself
        s.show(true);
        await until(() => s.state === 'shown', 5000, 'shown');
        f.conns.forEach((c) => c.destroy());
        await until(() => s.state !== 'shown', 2000, 'noticed');
        await until(() => s.state === 'shown', 9000, 'back by itself');
        // turned off in the middle of the start
        s.show(false, true); s.show(true);
        await until(() => s.state === 'intro', 5000, 'starting');
        s.show(false);
        await until(() => s.state === 'ready', 4000, 'and off');
        s.close(); f.close();
        console.log('ok   the scene: loaded before it plays, map, pages, dead man, off at once, renderer restart (idle ' + Math.round(bytes) + ' B/s)');
    }
    {
        const f = await fake.start(S('c'), { hello: { text: 0, canvas: 0 } }), s = make(S('c'));
        s.update(VAL, MEDIA, NAV); s.show(true);
        await until(() => s.state === 'old', 2000, 'an old renderer');
        assert.ok(!f.ops('layer').length, 'nothing drawn on it');
        s.close(); f.close();
    }

    /* ---------- the real renderer, where it is built ---------- */
    const host = path.join(ROOT, 'native', 'bcs-nav-render', 'build', 'host', 'host_service');
    if (fs.existsSync(host)) {
        const p = cp.spawn(host, [S('real')], { stdio: ['pipe', 'ignore', 'ignore'] });
        await until(() => fs.existsSync(S('real')), 4000, 'host_service');
        for (const th of T.ORDER) {
            const s = make(S('real'), { theme: th });
            s.refusals = 0;
            s.update(VAL, MEDIA, NAV); s.show(true);
            await until(() => s.state === 'shown', 9000, th + ' on the real renderer');
            for (let i = 0; i < 3; i++) { s.next(); await sleep(450); s.rpm(2000 + i * 2400); s.g(0.1 * i, 0.2); s.update(Object.assign({}, VAL, { speed: 10 * i }), MEDIA, NAV); }
            await sleep(200);
            const off = s._list().filter((k) => !s._blank(k) && s.layerState.get(s.L[k].ref) !== 'shown');
            assert.deepStrictEqual(off, [], th + ': every layer shown');
            assert.strictEqual(s.refusals, 0, th + ': nothing refused');
            s.close();
            await sleep(100);
        }
        p.kill();
        console.log('ok   the real bcs-nav-render takes all four themes, nothing refused');
    } else console.log('--   bcs-nav-render not built here: not tested against it');

    /* ---------- the app ---------- */
    const stage = path.join(ROOT, 'dist', 'bcs_cluster_theme');
    const f = await fake.start(S('cr.sock'));
    const ups = new Set(), upd = net.createServer((c) => { ups.add(c); c.on('error', () => {}); c.on('close', () => ups.delete(c)); });
    await new Promise((r) => upd.listen(S('updater.sock'), r));
    const lockNow = (on) => ups.forEach((c) => c.write(JSON.stringify({ type: 'state', sources: [{ id: 'f', type: 'https', label: FEED_BASE + '?id=a&v=3', status: 'ok' }], components: on ? [{ id: 'bcs-remote-lock', source: 'f' }] : [] }) + '\n'));
    fs.mkdirSync(S('nav')); fs.mkdirSync(S('data')); fs.writeFileSync(S('nav/status.json'), JSON.stringify({ state: 'showing' }));
    Object.assign(process.env, { BCS_CLUSTER_CR: S('cr.sock'), BCS_UPDATER_SOCK: S('updater.sock'), BCS_NAV_MAP_DIR: S('nav'), MGU_RENDERD_FILE: S('stream.bin') });
    const { headUnit } = require('./hu-stub');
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
    const tap = async (key) => { const t = disp.pageTargets.find((x) => x.key === key); assert.ok(t, key + ' in ' + disp.pageTargets.map((x) => x.key).join(', ')); t.run(); await sleep(80); return frame(); };
    let kmh = 0;
    const speed = setInterval(() => { if (kmh !== null) feed('statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(kmh * 64) }); }, 100);
    feed('statusGearboxDrive', { statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 'P' });
    const visible = () => Array.from(f.layers.values()).filter((l) => l.visible && !l.canvas).length;
    const t = (k) => Array.from(f.layers.values()).some((l) => l.kind === 'text' && l.visible && (f.ops('text').filter((m) => m.ref === l.ref && m.text !== undefined).slice(-1)[0] || l).text === k);
    await hu.ui.open('VIEW');
    let pg = await frame();
    assert.ok(/Before you start/.test(pg)); shot('1-disclaimer');
    await sleep(500);
    assert.strictEqual(f.ops('layer').length, 0, 'before I agree: nothing is even made');
    await tap('risk:ok');
    await until(() => visible() > 10, 5000, 'on the cluster after I agree, parked in P');
    await sleep(INTRO_MS + 400);
    pg = await frame();
    assert.ok(/On the cluster/.test(pg) && /SPORT/.test(pg) && /TRACK/.test(pg), pg); shot('2-themes');
    assert.ok(t('P') && t('0'), 'the gear and the speed');
    // parked only: moving gives BMW's back
    kmh = 50; feed('statusGearboxDrive', { statusActualGearDrive: 'G3', statusActualStageDrive: 'D' });
    await until(() => visible() === 0, 3000, 'BMW\'s own while moving');
    pg = await tap('set:tab:use'); assert.ok(/Parked only/.test(pg)); shot('3-use');
    await tap('set:driving');
    await until(() => visible() > 10, 5000, 'while driving, once I choose it');
    await sleep(INTRO_MS + 300);
    assert.ok(t('53') && t('D3'), '50 km/h as BMW shows it');
    // the BC button, through the car's own selection
    feed('statusKombiSelection', { statusActivationInstrumentPackBC: 1 }); feed('statusKombiSelection', { statusActivationInstrumentPackBC: 2 });
    await sleep(600);
    assert.ok(t('MUSIC'), 'BC: the music');
    // a mode turned off
    feed('statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 2 });
    await tap('set:sport');
    await until(() => visible() === 0, 3000, 'off in SPORT');
    await tap('set:sport');
    await until(() => visible() > 10, 5000, 'on in SPORT');
    await sleep(INTRO_MS + 300);
    // mph and F
    pg = await tap('set:tab:settings'); await tap('set:speed:mph'); await tap('set:temp:f'); shot('4-settings');
    feed('statusEngineTemperature', { temperatureEngineOilDrive: 148, temperatureEngineDrive: 138 });
    await sleep(500);
    assert.ok(t('33') && t('mph') && t('212\u00b0F'), 'mph and Fahrenheit');
    // another theme: made again
    await tap('set:tab:themes'); await tap('theme:apex');
    await until(() => f.ops('layer').some((l) => /248\.0/.test(l.fs || '')), 5000, 'APEX');
    await until(() => visible() > 10, 6000, 'APEX on');
    await sleep(INTRO_MS + 300);
    // the car's speed no longer read
    kmh = null;
    await until(() => visible() === 0, 6000, 'no speed: BMW\'s own');
    kmh = 50;
    await until(() => visible() > 10, 6000, 'read again');
    await sleep(INTRO_MS + 300);
    // the Store locked: this app too
    lockNow(true);
    await until(() => f.conns.size === 0, 2000, 'locked: gone from the cluster at once');
    pg = await frame(); assert.ok(/Locked by BCS/.test(pg)); shot('5-lock');
    await sleep(600); assert.strictEqual(f.conns.size, 0, 'and stays gone');
    lockNow(false);
    await until(() => visible() > 10, 6000, 'unlocked with the Store');
    // off
    await frame(); await tap('set:on');
    await until(() => f.conns.size === 0, 4000, 'off: nothing left in the cluster');
    clearInterval(speed);
    console.log('ok   the app: disclaimer, themes, parked / driving, modes, BC button, units, stale speed, BCS lock, off');
    process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
