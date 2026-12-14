'use strict';

// BCS CLUSTER (apps/bcs_cluster) against fakes of everything it talks to: Maps on cluster's two sockets
// (waze-on-cluster's render control and patch daemon), bcs-cluster-d's socket and the updater's (the Store's remote
// lock). The built app (python3 kit/tools/build.py bcs_cluster) runs in the stubbed head unit; each page is drawn
// to a PNG when SHOTS=<folder> is set. No car needed:
//   node kit/tools/test_cluster.js

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const M = require('../../apps/bcs_cluster/model');
const { feedOf, FEED_BASE } = require('../../apps/bcs_cluster/store_lock');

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
        assert.deepStrictEqual(M.clean(get({ source: 'video', show: 'x', size: 'full', card: 'off', hud_card: false })),
            { source: 'video', show: 'cluster', size: 'full', card: 'off', hud_card: false }, 'an unknown value: its default');
        assert.strictEqual(M.next('source', 'map'), 'video');
        assert.strictEqual(M.next('source', 'off'), 'map', 'round again');
        assert.strictEqual(M.wocShow({ source: 'map', show: 'both' }, false), 'both');
        assert.strictEqual(M.wocShow({ source: 'video', show: 'hud' }, false), 'hud', 'video: the map stays under it (the fallback while moving)');
        assert.strictEqual(M.wocShow({ source: 'map', show: 'both' }, true), 'off', 'locked: Maps on cluster off too');
        assert.strictEqual(M.wocShow({ source: 'off', show: 'both' }, false), 'off');
        assert.strictEqual(M.headline({ locked: true })[0], 'Locked by BCS');
        assert.strictEqual(M.headline({ agreed: true, service: { video: 'parked' }, s: { source: 'video', show: 'cluster' } })[0], 'Video: parked only');
        assert.strictEqual(M.headline({ agreed: true, service: {}, s: { source: 'map', show: 'both', size: 'full' }, map: 'Showing map' })[0], 'Map on cluster + HUD, full');
        assert.ok(/parked/.test(M.videoLine({ settings: { source: 'video' }, video: 'parked' })));
        assert.strictEqual(M.guideLine({ guide_running: true, guide: { distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min' } }),
            'Next: 200 m · Jalan Ampang   Arrival 18:42 (12 min)');
        console.log('ok   model: choices, Maps on cluster\'s show-on, the page\'s lines');
    }
    /* ---------- the Store's lock, read from the updater's state ---------- */
    {
        const st = { sources: [{ id: 's1', type: 'github', label: 'robertnisipeanu/mgu-store' }, { id: 'f', type: 'https', label: FEED_BASE + '?id=abc&v=3.4.38&hmi=ID7', status: 'ok' }],
            components: [{ id: 'bcs-remote-lock', source: 'f' }, { id: 'bcs-remote-lock', source: 's1' }] };
        assert.strictEqual(feedOf(st).id, 'f', 'the BCS feed found as the Store finds it');
        console.log('ok   Store lock: the BCS feed in the updater\'s state');
    }

    /* ---------- the built app in the stubbed head unit ---------- */
    const stage = path.join(__dirname, '..', '..', 'dist', 'bcs_cluster');
    if (!fs.existsSync(path.join(stage, 'source'))) { console.log('skip app: build it first (python3 kit/tools/build.py bcs_cluster)'); return; }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-cluster-'));
    const S = (n) => path.join(dir, n);
    // Maps on cluster: the render says where the map shows and the turn card; patchd that CarPlay is patched
    const rs = { ev: 'status', state: 'showing', page: 'map', cluster: 1, hud: 0, hud_state: 'off', hud_width_pct: 0, hud_x: 0, hud_y: 0, hud_keep_shown: 0, turn_card: 'top', hide_bmw_guidance: 1 };
    const render = await fake(S('woc.sock'), () => rs);
    render.onMsg = (m) => {
        if (m.cmd === 'cluster' || m.cmd === 'hud') { rs[m.cmd] = Number(m.on); render.send(rs); }
        if (m.cmd === 'turn_card') { rs.turn_card = m.mode; render.send(rs); }
    };
    const ps = { ev: 'status', state: 'patched', panel: 'high', mode: 'avb', res: '1088x480', carplay: 'running', aa: { state: 'patched', aapd: 'running' } };
    const patch = await fake(S('patch.sock'), () => ps);
    patch.onMsg = (m, c) => { if (m.cmd === 'status') c.write(JSON.stringify(ps) + '\n'); if (m.cmd === 'cluster' || m.cmd === 'hud') c.write(JSON.stringify({ ev: 'saved', cmd: m.cmd }) + '\n'); };
    // bcs-cluster-d: echoes the settings in its status
    const svcState = { ev: 'status', version: '0.1.0', settings: Object.assign({}, M.DEFAULTS), locked: false, render: 'up', parked: true, video: 'off', full: 'off', guide: { kind: 'left', distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min' }, guide_running: true };
    const svc = await fake(S('svc.sock'), () => svcState);
    svc.onMsg = (m) => {
        if (m.cmd === 'set') { Object.keys(m).forEach((k) => { if (k !== 'cmd') svcState.settings[k] = m[k]; }); svcState.video = svcState.settings.source === 'video' ? 'parked' : 'off'; svcState.full = svcState.settings.size === 'full' ? 'live' : 'off'; svc.send(svcState); }
        if (m.cmd === 'lock') { svcState.locked = m.on; svc.send(svcState); }
    };
    const updater = await fake(S('updater.sock'));
    Object.assign(process.env, { BCS_WOC_RENDER: S('woc.sock'), BCS_WOC_PATCH: S('patch.sock'), BCS_WOC_PENDING: S('none1'), BCS_WOC_AA_PENDING: S('none2'),
        BCS_CLUSTER_SOCK: S('svc.sock'), BCS_UPDATER_SOCK: S('updater.sock'), MGU_RENDERD_FILE: S('stream.bin') });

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
    const frame = async () => { strs.length = 0; await hu.loopFn(); if (strs.some((x) => /CLUSTER|Before you start|Locked by BCS/.test(x))) drawn = strs.join(' | '); return drawn; };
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
    await until(() => svc.cmds('hello').length, 3000, 'the app says hello to bcs-cluster-d');
    // first start: the disclaimer, and bcs-cluster-d told to draw nothing yet
    let f = await frame();
    assert.ok(/Before you start/.test(f), 'the disclaimer first: ' + f.slice(0, 200));
    assert.deepStrictEqual(svc.cmds('lock')[0], { cmd: 'lock', on: true }, 'before I agree: nothing of BCS CLUSTER drawn');
    assert.ok(disp.own(), 'the kit runs the screen (touch)');
    shot('1-disclaimer');
    f = await tap('risk:ok');
    await until(() => svc.cmds('lock').some((m) => m.on === false), 2000, 'agreed: drawing allowed');
    assert.ok(/CLUSTER/.test(f) && /Phone map/.test(f) && /BCS TUBE/.test(f), 'the main page: ' + f.slice(0, 300));
    await sleep(300); f = await frame();
    assert.ok(/CarPlay map: Patched/.test(f), 'CarPlay\'s status from Maps on cluster: ' + f);
    assert.ok(/Map on cluster/.test(f), 'the chip: the map shows on the cluster');
    shot('2-main-map');
    // Where: Both -> Maps on cluster asked to show on the HUD too; bcs-cluster-d told
    await tap('set:show:both');
    await until(() => render.cmds('hud').some((m) => m.on === '1'), 2000, 'Maps on cluster: the HUD on');
    await until(() => svcState.settings.show === 'both', 2000, 'bcs-cluster-d told: both');
    // full size
    await tap('set:size:full');
    await until(() => svcState.settings.size === 'full', 2000, 'full size');
    f = await frame();
    assert.ok(/Full size: the map fills the middle/.test(f), 'the full-size note');
    shot('3-main-full-both');
    // the turn card below the arrow: Maps on cluster's own card moves (normal size)
    await tap('set:card:bottom');
    await until(() => render.cmds('turn_card').some((m) => m.mode === 'bottom'), 2000, 'Maps on cluster: card below');
    // BCS TUBE: the video note; moving -> the drive heartbeat says so
    await tap('set:source:video');
    await until(() => svcState.settings.source === 'video', 2000, 'source video');
    f = await frame();
    assert.ok(/parked/.test(f), 'video: parked only, said');
    shot('4-main-video');
    speedH({ speedVehicleCentreOfGravity: 40 * 64 });   // 40 km/h
    await until(() => svc.cmds('drive').slice(-1)[0] && svc.cmds('drive').slice(-1)[0].parked === false, 2500, 'moving said to bcs-cluster-d');
    speedH({ speedVehicleCentreOfGravity: 0 });
    // Off: Maps on cluster off too
    await tap('set:source:off');
    await until(() => rs.cluster === 0 && rs.hud === 0, 2000, 'Off: Maps on cluster shows BMW\'s own content');
    await tap('set:source:map');
    await until(() => rs.cluster === 1 && rs.hud === 1, 2000, 'back on: both');
    // the Store's remote lock: the feed lists bcs-remote-lock -> the lock page, everything off
    const lockedState = { type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE + '?id=x', status: 'ok' }], components: [{ id: 'bcs-remote-lock', source: 'feed1', kind: 'tool' }] };
    updater.send(lockedState);
    await until(() => svc.cmds('lock').slice(-1)[0].on === true, 3000, 'locked: bcs-cluster-d told');
    await until(() => rs.cluster === 0 && rs.hud === 0, 3000, 'locked: Maps on cluster off');
    f = await frame();
    assert.ok(/Locked by BCS/.test(f), 'the lock page');
    shot('5-locked');
    // a feed that errs changes nothing (fails open only before the first answer); unlocked by the feed again
    updater.send({ type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE, status: 'error' }], components: [] });
    await sleep(200); f = await frame();
    assert.ok(/Locked by BCS/.test(f), 'a feed error keeps the lock');
    updater.send({ type: 'state', sources: [{ id: 'feed1', type: 'https', label: FEED_BASE, status: 'ok' }], components: [] });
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
    console.log('ok   app: disclaimer, the page\'s choices to Maps on cluster and bcs-cluster-d, the speed heartbeat, the Store\'s remote lock and its backdoor');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
