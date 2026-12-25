'use strict';

// BCS NAV (apps/bcs_nav) against fakes of everything it talks to: BCS NAV Map's two sockets
// (bcs-nav-map's render control and patch daemon), bcs-nav-d's socket and the updater's (the Store's remote
// lock). The built app (python3 kit/tools/build.py bcs_nav) runs in the stubbed head unit; each page is drawn
// to a PNG when SHOTS=<folder> is set. No car needed:
//   node kit/tools/test_nav.js

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const M = require('../../apps/bcs_nav/model');
const { feedOf, FEED_BASE } = require('../../apps/bcs_nav/store_lock');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
    const end = Date.now() + (ms || 3000);
    while (!fn()) { if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(10); }
}

// a newline-JSON server: what it got, a way to answer every connection
function fake(sock, hello) {
    const d = { got: [], conns: new Set() };
    d.server = net.createServer((c) => {
        d.conns.add(c);
        c.setEncoding('utf8');
        let buf = '';
        c.on('data', (x) => {
            buf += x;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); d.got.push(m); if (d.onMsg) d.onMsg(m, c); } catch (e) { /* not ours */ } }
        });
        c.on('error', () => {});
        c.on('close', () => d.conns.delete(c));
        if (hello) c.write(JSON.stringify(typeof hello === 'function' ? hello() : hello) + '\n');
    });
    d.send = (o) => d.conns.forEach((c) => c.write(JSON.stringify(o) + '\n'));
    d.cmds = (cmd) => d.got.filter((m) => m.cmd === cmd);
    return new Promise((r) => d.server.listen(sock, () => r(d)));
}

(async () => {
    /* ---------- the model ---------- */
    {
        const get = (o) => (k) => o[k];
        assert.deepStrictEqual(M.clean(get({})), M.DEFAULTS, 'nothing saved: the defaults');
        assert.deepStrictEqual(M.clean(get({ cluster: 'video', hud: 'x', size: 'full', card: 'off', hud_card: false })),
            { cluster: 'video', hud: 'off', size: 'full', card: 'off', hud_card: false, ring_inset: 0, sides: false, edge: 'wide', hp_max: 0, spd_max: 330, spd_unit: 'km/h', vitals: true, hud_pct: 85, hud_x: 0, hud_y: 0 }, 'an unknown value: its default');
        // 1.0.x settings: one source, where it showed
        const old = M.clean(get({ source: 'video', show: 'both' }));
        assert.ok(old.cluster === 'video' && old.hud === 'video', '1.0.x both: each display');
        assert.strictEqual(M.clean(get({ source: 'map', show: 'hud' })).cluster, 'off', '1.0.x HUD only');
        assert.strictEqual(M.clean(get({ hud_pct: 12, hud_x: 999 })).hud_pct, 85, 'a size out of range: full');
        assert.strictEqual(M.hudPctStep(0, 1), 85, 'full: no bigger');
        assert.strictEqual(M.hudPctStep(85, -1), 80, 'smaller: 80 %');
        assert.deepStrictEqual([0, 0.5, 50, 100, null].map((v) => M.dashSpeed(v)), [0, 0, 51, 102, null], 'the speed as BMW shows it');
        assert.deepStrictEqual([0, 0.5, 100, 200].map((v) => M.dashSpeed(v, 'mph')), [0, 0, 63, 127], '1.8.21: in miles');
        assert.deepStrictEqual(M.hudMove(395, 0, 'right'), [400, 0], 'kept within 400 px');
        assert.strictEqual(M.next('cluster', 'map'), 'video');
        assert.strictEqual(M.next('cluster', 'off'), 'map', 'round again');
        assert.strictEqual(M.wocShow({ cluster: 'map', hud: 'map' }, false), 'both');
        assert.strictEqual(M.wocShow({ cluster: 'video', hud: 'map' }, false), 'hud', 'BCS TUBE on the cluster, the map on the HUD');
        assert.strictEqual(M.wocShow({ cluster: 'map', hud: 'map' }, true), 'off', 'locked: BCS NAV Map off too');
        assert.strictEqual(M.wocShow({ cluster: 'off', hud: 'video' }, false), 'off');
        assert.strictEqual(M.headline({ locked: true })[0], 'Locked by BCS');
        assert.strictEqual(M.headline({ agreed: true, service: { video: 'parked' }, s: { cluster: 'video', hud: 'off' } })[0], 'Video: parked only');
        assert.strictEqual(M.headline({ agreed: true, service: {}, s: { cluster: 'map', hud: 'map', size: 'full' }, map: 'Showing map' })[0], 'Map on cluster + HUD, full');
        assert.ok(/parked/.test(M.videoLine({ settings: { cluster: 'video' }, video: 'parked' })));
        assert.strictEqual(M.guideLine({ guide_running: true, guide: { distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min', dist_left: '18 km' } }),
            'Next: 200 m · Jalan Ampang   ETA 18:42 · 12 min · 18 km');
        assert.strictEqual(M.clean((k) => ({ card: 'bottom' })[k]).card, 'top', '1.0.1\'s Below reads as the top');
        console.log('ok   model: choices, BCS NAV Map\'s show-on, the page\'s lines');
    }
    /* ---------- the Store's lock, read from the updater's state ---------- */
    {
        const st = { sources: [{ id: 's1', type: 'github', label: 'robertnisipeanu/mgu-store' }, { id: 'f', type: 'https', label: FEED_BASE + '?id=abc&v=3.4.38&hmi=ID7', status: 'ok' }],
            components: [{ id: 'bcs-remote-lock', source: 'f' }, { id: 'bcs-remote-lock', source: 's1' }] };
        assert.strictEqual(feedOf(st).id, 'f', 'the BCS feed found as the Store finds it');
        console.log('ok   Store lock: the BCS feed in the updater\'s state');
    }

    /* ---------- the built app in the stubbed head unit ---------- */
    const stage = path.join(__dirname, '..', '..', 'dist', 'bcs_nav');
    if (!fs.existsSync(path.join(stage, 'source'))) { console.log('skip app: build it first (python3 kit/tools/build.py bcs_nav)'); return; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-nav-'));
    const S = (n) => path.join(dir, n);
    // BCS NAV Map: the render says where the map shows and the turn card; patchd that CarPlay is patched
    const rs = { ev: 'status', state: 'showing', page: 'map', cluster: 1, hud: 0, hud_state: 'off', hud_width_pct: 0, hud_x: 0, hud_y: 0, hud_keep_shown: 0, turn_card: 'top', hide_bmw_guidance: 1 };
    const render = await fake(S('woc.sock'), () => rs);
    render.onMsg = (m) => {
        if ((m.cmd === 'cluster' || m.cmd === 'hud') && m.on !== undefined) { rs[m.cmd] = Number(m.on); render.send(rs); }
        if (m.cmd === 'hud' && m.hud_width_pct !== undefined) { rs.hud_width_pct = Number(m.hud_width_pct); render.send(rs); }
        if (m.cmd === 'hud' && m.hud_x !== undefined) { rs.hud_x = Number(m.hud_x); rs.hud_y = Number(m.hud_y); render.send(rs); }
        if (m.cmd === 'turn_card') { rs.turn_card = m.mode; render.send(rs); }
    };
    const ps = { ev: 'status', state: 'patched', panel: 'high', mode: 'avb', res: '1088x480', carplay: 'running', aa: { state: 'patched', aapd: 'running' }, bcs_power: 'on' };
    const patch = await fake(S('patch.sock'), () => ps);
    patch.onMsg = (m, c) => { if (m.cmd === 'status') c.write(JSON.stringify(ps) + '\n'); if (m.cmd !== 'status') c.write(JSON.stringify({ ev: 'saved', cmd: m.cmd }) + '\n'); };
    // BCS NAV Map's logs service: a send answers the relay's code
    const logsSvc = await fake(S('logs.sock'));
    logsSvc.onMsg = (m, c) => { if (m.cmd === 'send') { logsSvc.extra = m.extra; setTimeout(() => c.write(JSON.stringify({ ev: 'state', sending: false, sent: 'NAV42' }) + '\n'), 50); } };
    // bcs-nav-d: echoes the settings in its status
    const svcState = { ev: 'status', version: '0.1.0', settings: Object.assign({}, M.DEFAULTS), locked: false, render: 'up', parked: true, video: 'off', full: 'off', guide: { kind: 'left', distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min' }, guide_running: true };
    const svc = await fake(S('svc.sock'), () => svcState);
    svc.onMsg = (m) => {
        if (m.cmd === 'set') { Object.keys(m).forEach((k) => { if (k !== 'cmd') svcState.settings[k] = m[k]; }); svcState.video = svcState.settings.cluster === 'video' || svcState.settings.hud === 'video' ? 'parked' : 'off'; svcState.full = svcState.settings.size === 'full' ? 'live' : 'off'; svc.send(svcState); }
        if (m.cmd === 'lock') { svcState.locked = m.on; svc.send(svcState); }
    };
    const updater = await fake(S('updater.sock'));
    Object.assign(process.env, { BCS_WOC_RENDER: S('woc.sock'), BCS_WOC_PATCH: S('patch.sock'), BCS_WOC_PENDING: S('none1'), BCS_WOC_AA_PENDING: S('none2'),
        BCS_CLUSTER_SOCK: S('svc.sock'), BCS_UPDATER_SOCK: S('updater.sock'), BCS_LOCK_AGAIN: '0', BCS_WOC_LOGS: S('logs.sock'), MGU_RENDERD_FILE: S('stream.bin') });

    fs.writeFileSync(path.join(dir, 'lock-state'), '0');     // BCS has opened this car
    const { headUnit } = require('./hu-stub');
    const quiet = { info() {}, warn() {}, error(m, e) { throw e || new Error(m); }, debug() {} };
    const hu = headUnit(stage, { dataDir: dir, fresh: true, image: () => Promise.resolve(), log: quiet });
    const disp = hu.display;
    { const pres = disp.present.bind(disp); disp.present = (n, cv, si) => { hu.lastCv = cv; return pres(n, cv, si); }; }
    let speedH = null;
    hu.ctx.signals = { watch: async (i, n, h) => { if (h && h.statusCarSpeed2) { speedH = h.statusCarSpeed2; speedH({ speedVehicleCentreOfGravity: 0 }); } return {}; }, proxy: async (i) => ({ i }), set: async () => {}, call: async () => Promise.reject(new Error('no')), on: async () => {} };
    hu.ctx.onPageFocus = (fn) => { disp.onPageFocus = fn; };
    hu.ctx.focus = (k) => disp.focusPage(k);
    const strs = []; const RecP = require(path.join(hu.kitDir, 'record')).Recorder.prototype, rText = RecP.text;
    RecP.text = function (str) { strs.push(String(str)); if (strs.length > 4000) strs.splice(0, 2000); return rText.apply(this, arguments); };
    disp.gpu.touch = true;
    hu.start();
    disp._place();
    const { Canvas } = require(path.join(hu.kitDir, 'canvas')), { play } = require(path.join(hu.kitDir, 'record'));
    // the words of the page as last drawn (the app draws again only on a change, or once a second)
    let drawn = '';
    const frame = async () => { strs.length = 0; await hu.loopFn(); if (strs.some((x) => /^NAV$|^NAV · (HUD|Gauges.*)$|Before you start|Locked by BCS/.test(x))) drawn = strs.join(' | '); return drawn; };
    const shot = (name) => {
        if (!process.env.SHOTS || !hu.lastCv) return;
        const src = hu.lastCv, c = new Canvas(src.w || 1600, (src.h || 520) + ((disp.place && disp.place.extra) || 0));
        play(src.words(), c);
        fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), c.png());
    };
    const tap = async (key) => {
        const t = disp.pageTargets.find((x) => x.key === key);
        assert.ok(t, 'a target ' + key + ' in ' + disp.pageTargets.map((x) => x.key).join(', '));
        t.run(); await sleep(60); return frame();
    };
    await hu.ui.open('VIEW');
    await until(() => svc.cmds('hello').length, 3000, 'the app says hello to bcs-nav-d');
    // first start: the disclaimer, and bcs-nav-d told to draw nothing yet
    let f = await frame();
    assert.ok(/Before you start/.test(f), 'the disclaimer first: ' + f.slice(0, 200));
    assert.deepStrictEqual(svc.cmds('lock')[0], { cmd: 'lock', on: true }, 'before I agree: nothing of BCS NAV drawn');
    assert.ok(disp.own(), 'the kit runs the screen (touch)');
    shot('1-disclaimer');
    f = await tap('risk:ok');
    await until(() => svc.cmds('lock').some((m) => m.on === false), 2000, 'agreed: drawing allowed');
    assert.ok(/NAV/.test(f) && /Phone map/.test(f) && /BCS TUBE/.test(f), 'the main page: ' + f.slice(0, 300));
    await sleep(300); f = await frame();
    assert.ok(/CarPlay map: Patched/.test(f), 'CarPlay\'s status from BCS NAV Map: ' + f);
    assert.ok(/Map on cluster/.test(f), 'the chip: the map shows on the cluster');
    shot('2-main-map');
    // Where: Both -> BCS NAV Map asked to show on the HUD too; bcs-nav-d told
    // 1.1.0: the HUD its own choice: the map there too
    await tap('set:hud:map');
    await until(() => render.cmds('hud').some((m) => m.on === '1'), 2000, 'BCS NAV Map: the HUD on');
    await until(() => svcState.settings.hud === 'map', 2000, 'bcs-nav-d told: the HUD the map');
    // full size
    await tap('set:size:full');
    await until(() => svcState.settings.size === 'full', 2000, 'full size');
    f = await frame();
    assert.ok(/Full size: the map fades into the dials/.test(f) && !/edge into the dials/.test(f), 'the full-size note; 1.8.3: no edge choice');
    shot('3-main-full-both');
    // the speed and right side go to bcs-nav-d (drawn in full size)
    await until(() => svc.cmds('vitals').length > 0, 3000, 'vitals sent to bcs-nav-d');
    const vm = svc.cmds('vitals').slice(-1)[0];
    assert.ok('kmh' in vm && vm.right && vm.right.page === 'media' && !('bc' in vm), 'vitals: kmh, the right side\'s page');
    console.log('ok   app: the speed and right side sent to bcs-nav-d');
    // 1.3.3: BCS NAV off as a whole: two presses, patchd told; its off page; on again (the fake patchd's status follows)
    const prevOnMsg = patch.onMsg;
    patch.onMsg = (m, c) => { if (m.cmd === 'bcs-power') ps.bcs_power = m.on ? 'on' : 'off'; if (prevOnMsg) prevOnMsg(m, c); };
    await tap('act:poweroff');
    assert.ok(!patch.cmds('bcs-power').length, 'one press: not yet (press again)');
    await tap('act:poweroff');
    await until(() => patch.cmds('bcs-power').some((m) => m.on === 0), 2000, 'patchd told: off');
    patch.send({ ev: 'bcs-power-reply', ok: true, on: false });
    let fo = '';
    for (let i = 0; i < 60 && !(/BCS NAV is turned off/.test(fo) && disp.pageTargets.some((x) => x.key === 'act:poweron')); i++) { await sleep(50); fo = await frame(); }
    assert.ok(/BCS NAV is turned off/.test(fo), 'the off page: ' + fo.slice(0, 300));
    await tap('act:poweron');
    await until(() => patch.cmds('bcs-power').some((m) => m.on === 1), 2000, 'patchd told: on');
    patch.send({ ev: 'bcs-power-reply', ok: true, on: true });
    for (let i = 0; i < 60 && /BCS NAV is turned off/.test(fo); i++) { await sleep(50); fo = await frame(); }
    assert.ok(!/BCS NAV is turned off/.test(fo), 'the main page again');
    console.log('ok   app: BCS NAV turned off (two presses) and on again through patchd');
    // the turn card below the arrow: BCS NAV Map's own card moves (normal size)
    // 1.0.2: the card is a switch (always at the top): off, then on again
    await tap('set:card');
    await until(() => render.cmds('turn_card').some((m) => m.mode === 'off'), 2000, 'BCS NAV Map: card off');
    await tap('set:card');
    await until(() => svcState.settings.card === 'top', 2000, 'card on again, at the top');
    // BCS TUBE: the video note; moving -> the drive heartbeat says so
    await tap('set:cluster:video');
    await until(() => svcState.settings.cluster === 'video', 2000, 'the cluster: BCS TUBE');
    await until(() => render.cmds('cluster').some((m) => m.on === '0'), 2000, 'BCS NAV Map off the cluster (the HUD keeps the map)');
    f = await frame();
    assert.ok(/parked/.test(f), 'video: parked only, said');
    shot('4-main-video');
    speedH({ speedVehicleCentreOfGravity: 40 * 64 });   // 40 km/h
    await until(() => svc.cmds('drive').slice(-1)[0] && svc.cmds('drive').slice(-1)[0].parked === false, 2500, 'moving said to bcs-nav-d');
    speedH({ speedVehicleCentreOfGravity: 0 });
    // Off: BCS NAV Map off too
    await tap('set:cluster:off'); await tap('set:hud:off');
    await until(() => rs.cluster === 0 && rs.hud === 0, 2000, 'Off: BCS NAV Map shows BMW\'s own content');
    await tap('set:cluster:map'); await tap('set:hud:map');
    await until(() => rs.cluster === 1 && rs.hud === 1, 2000, 'back on: both');
    // no bar of buttons any more: everything on the page
    assert.ok(!JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'apps', 'bcs_nav', 'app.json'), 'utf8')).screens.some((x) => x.buttons), 'no bar buttons');
    // the HUD page: size and place, to BCS NAV Map (its HUD map) and bcs-nav-d (BCS TUBE, the HUD card)
    // 1.8.21: the gauges' page: the speed's unit and top, sent with the speed
    f = await tap('go:gauges');
    assert.ok(/NAV · Gauges/.test(f) && /Speed gauge goes up to \(km\/h\)/.test(f) && /330/.test(f), 'the gauges\' page: ' + f.slice(0, 300));
    shot('5-gauges');
    // 1.8.39: the colours of CarPlay's cluster map: not with a patchd that cannot; then asked, and shown as it answers
    assert.ok(/CarPlay map on the cluster \(once/.test(f) && !disp.pageTargets.some((x) => /map_colours/.test(x.key)), 'an older patchd: greyed');
    ps.carplay_view = { colours: 'night', same_view: 0, dropped: false, supported: true, hooks_why: null, panels_info: 0 };
    patch.send(ps);
    for (let i = 0; i < 60 && !disp.pageTargets.some((x) => x.key === 'set:map_colours:auto'); i++) { await sleep(50); f = await frame(); }
    assert.ok(/CarPlay map on the cluster \|/.test(f) && /Dark/.test(f) && /Light/.test(f), 'the choice: ' + f.slice(0, 300));
    shot('5b-map-colours');
    await tap('set:map_colours:auto');
    await until(() => patch.cmds('carplay-view').length === 1, 2000, 'patchd asked');
    assert.deepStrictEqual(patch.cmds('carplay-view')[0], { cmd: 'carplay-view', colours: 'auto' });
    ps.carplay_view = Object.assign({}, ps.carplay_view, { colours: 'auto' });
    patch.send({ ev: 'carplay-view-reply', ok: true, carplay_view: ps.carplay_view }); await sleep(60);
    await tap('set:map_colours:auto'); assert.strictEqual(patch.cmds('carplay-view').length, 1, 'chosen already: nothing sent');
    const vit = () => svc.cmds('vitals').pop();
    await tap('set:spd_max:280'); await sleep(400);
    assert.deepStrictEqual([vit().unit, vit().max], ['km/h', 280]);
    f = await tap('set:spd_unit:mph'); await sleep(400);
    assert.ok(/up to \(mph\)/.test(f) && vit().unit === 'mph' && vit().max === 200 && vit().gear === '', 'miles: up to 200');
    await tap('set:hp_max:600'); await tap('set:spd_unit:km/h'); await sleep(400);
    assert.strictEqual(vit().max, 330);
    f = await tap('gauges:done'); assert.ok(/Size on the cluster/.test(f), 'and back');
    f = await tap('go:hud');
    assert.ok(/Size on the HUD/.test(f) && /Full/.test(f) && /Centre/.test(f), 'the HUD page: ' + f.slice(0, 300));
    await tap('hud:smaller');
    await until(() => svcState.settings.hud_pct === 80, 2000, 'bcs-nav-d told: 80 %');
    await until(() => rs.hud_width_pct === 80, 3000, 'BCS NAV Map: its HUD map at 80 %');
    await tap('hud:right'); await tap('hud:up');
    await until(() => svcState.settings.hud_x === 10 && svcState.settings.hud_y === -10, 2000, 'bcs-nav-d told the place');
    await until(() => rs.hud_x === 10 && rs.hud_y === -10, 3000, 'BCS NAV Map: its HUD map moved');
    f = await frame();
    assert.ok(/80 %/.test(f) && /10 px right, 10 px up/.test(f), 'the page says so: ' + f.slice(0, 400));
    shot('6-hud');
    await tap('hud:centre');
    await until(() => rs.hud_x === 0 && rs.hud_y === 0, 3000, 'centred');
    f = await tap('hud:done');
    assert.ok(/Phone map/.test(f), 'back on the main page');
    // the cluster map in error: its reason and what to do, on the page
    rs.state = 'error'; rs.reason = 'cluster renderer not reachable'; render.send(rs);
    await sleep(200); f = await frame();
    assert.ok(/Error — cluster renderer not reachable/.test(f) && /restart the head unit/.test(f), 'the reason shown: ' + f);
    assert.ok(/Map error/.test(f), 'the chip');
    // Send logs to BCS: the code back on the page, the app's state in the report
    f = await tap('act:logs');
    await until(() => logsSvc.extra, 3000, 'the logs service asked to send');
    assert.ok(/BCS NAV/.test(logsSvc.extra) && /cluster renderer not reachable/.test(logsSvc.extra), 'the app\'s state in it');
    await sleep(200); f = await frame();
    assert.ok(/Your code: NAV42/.test(f), 'the code shown: ' + f);
    shot('7-error-logs');
    rs.state = 'showing'; rs.reason = ''; render.send(rs);
    // the Store's remote lock: the feed lists bcs-remote-lock -> the lock page, everything off
    const lockedState = { type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE + '?id=x', status: 'ok' }], components: [{ id: 'bcs_store', installed: '3.5.4' }, { id: 'bcs-remote-lock', source: 'feed1', kind: 'tool' }] };
    updater.send(lockedState);
    await until(() => svc.cmds('lock').slice(-1)[0].on === true, 3000, 'locked: bcs-nav-d told');
    await until(() => rs.cluster === 0 && rs.hud === 0, 3000, 'locked: BCS NAV Map off');
    f = await frame();
    assert.ok(/Locked by BCS/.test(f), 'the lock page');
    shot('5-locked');
    // a feed that errs changes nothing (fails open only before the first answer); unlocked by the feed again
    updater.send({ type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE, status: 'error' }], components: [] });
    await sleep(200); f = await frame();
    assert.ok(/Locked by BCS/.test(f), 'a feed error keeps the lock');
    updater.send({ type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE, status: 'ok' }], components: [{ id: 'bcs_store', installed: '3.5.4' }] });
    await until(() => svc.cmds('lock').slice(-1)[0].on === false, 3000, 'unlocked');
    await until(() => rs.cluster === 1, 3000, 'unlocked: the map back');
    f = await frame();
    assert.ok(!/Locked by BCS/.test(f), 'the main page again');
    // the logo backdoor: 10 taps unlock for good
    updater.send(lockedState);
    await until(() => svc.cmds('lock').slice(-1)[0].on === true, 3000, 'locked again');
    await frame();
    for (let i = 0; i < 10; i++) await tap('lock:logo');
    await until(() => svc.cmds('lock').slice(-1)[0].on === false, 3000, 'the backdoor unlocks');
    updater.send(lockedState);
    await sleep(300); f = await frame();
    assert.ok(!/Locked by BCS/.test(f), 'and it stays unlocked: the backdoor is for good on this install');
    assert.ok(fs.existsSync(path.join(dir, 'lock-override')), 'its marker kept in the app\'s data');
    console.log('ok   app: disclaimer, the page\'s choices to BCS NAV Map and bcs-nav-d, the speed heartbeat, the Store\'s remote lock and its backdoor');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
