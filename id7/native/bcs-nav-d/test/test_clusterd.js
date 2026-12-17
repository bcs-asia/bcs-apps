'use strict';
// bcs-nav-d against a fake cluster-render (its socket's binary messages read back), a fake app, a fake guide card
// and a fake BCS TUBE frame file. No car needed:  node test/test_clusterd.js
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const L = require('../layout.js');
const V = require('../mgvf.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const end = Date.now() + (ms || 3000); while (!fn()) { if (Date.now() > end) throw new Error('timed out: ' + what); await sleep(10); } }

function fakeRender(sock) {
    const r = { msgs: [], frames: [] };
    r.server = net.createServer((c) => {
        r.conn = c;
        let buf = Buffer.alloc(0);
        c.on('data', (d) => {
            buf = Buffer.concat([buf, d]);
            while (buf.length >= 5) {
                const n = buf.readUInt32LE(0);
                if (buf.length < 4 + n) break;
                const t = buf[4], body = buf.slice(5, 4 + n);
                buf = buf.slice(4 + n);
                if (t === 0x4a) {
                    const m = JSON.parse(body.toString('utf8'));
                    r.msgs.push(m);
                    if (m.op === 'hello') c.write(ev({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:800x480', host_layers: 1, host_hide: 1, render_state: 1, text: 1 }));
                } else if (t === 0x46) r.frames.push({ ref: body.readUInt32LE(0), bytes: body.length - 14 - body.readUInt16LE(12) * 8 });
            }
        });
        c.on('error', () => {});
    });
    const ev = (o) => { const b = Buffer.from(JSON.stringify(o)); const m = Buffer.alloc(5 + b.length); m.writeUInt32LE(b.length + 1, 0); m[4] = 0x4a; b.copy(m, 5); return m; };
    r.ops = (op) => r.msgs.filter((m) => m.op === op);
    r.layer = (pred) => r.ops('layer').find(pred);
    r.lastSet = (ref) => Object.assign.apply(null, [{}].concat(r.msgs.filter((m) => m.ref === ref && (m.op === 'layer' || m.op === 'set'))));
    return new Promise((res) => r.server.listen(sock, () => res(r)));
}

function mgvf(file, w, h, seq, format) {
    const fb = w * h * 3 / 2, b = Buffer.alloc(64 + 3 * fb, 128);
    [V.MAGIC, 1, w, h, seq, seq % 3, 3, 1, 0, format || 0].forEach((v, i) => b.writeUInt32LE(v >>> 0, i * 4));
    fs.writeFileSync(file + '.tmp', b); fs.renameSync(file + '.tmp', file);
}

(async () => {
    /* layout */
    const s = L.clean({});
    let p = L.plan({ s: s, parked: true, video: null, card: null });
    assert.ok(!p.full && !p.host && !p.video.length, 'normal map: Maps on cluster draws it, nothing of ours');
    p = L.plan({ s: L.clean({ size: 'full' }), card: { kind: 'left' } });
    // 1.3.0: Cockpit+'s full view: the 1632x720 stream at 144,76 1632x540, its invisible rows cut, the dial mask
    assert.deepStrictEqual(p.full, { x: 144, y: 76, w: 1632, h: 540 }, 'full: Cockpit+\'s full view rect');
    assert.ok(!p.ring, 'no erase layer: the renderer masks the map itself');
    assert.deepStrictEqual(p.host.part, { src_x: 0, src_y: 50, src_w: 1088, src_h: 360 }, '1.3.1: rows 76-616 of 720 in the map target\'s own 1088x480 (the renderer refused the stream\'s size)');
    assert.ok(p.host.mask_mode === 1 && p.host.mask_feather === 36, 'the dial mask, a tight edge by default');
    assert.strictEqual(L.plan({ s: L.clean({ size: 'full', edge: 'wide' }) }).host.mask_feather, 84, 'a wide edge');
    assert.ok(p.fullCard && p.hudCard, 'cards on the full map and the HUD');
    // 1.3.1: normal size: the guide's card drawn on the map when BCS NAV Map has none; its own otherwise
    p = L.plan({ s: L.clean({}), card: { kind: 'left' }, cardFrom: 'guide' });
    assert.ok(p.mapCard && p.mapCard.y === 50 && p.mapCard.x + p.mapCard.w / 2 === 544 && p.mapEta, 'the guide\'s card on the normal map, under the M logo');
    assert.ok(L.plan({ s: L.clean({}), card: { kind: 'left' }, cardFrom: 'map' }).mapCard, '1.3.2: BCS NAV Map\'s too (it no longer draws its own)');
    assert.ok(!L.plan({ s: L.clean({ card: 'off' }), card: { kind: 'left' }, cardFrom: 'guide' }).mapCard, 'card off: none');
    p = L.plan({ s: L.clean({ size: 'full', cluster: 'off', hud: 'map' }) });
    assert.ok(!p.full, 'HUD only: no full size on the cluster');
    p = L.plan({ s: L.clean({ cluster: 'video', hud: 'video' }), parked: false, video: { w: 1600, h: 520 } });
    assert.ok(!p.video.length && p.why === 'parked' && !p.wantVideo, 'moving: no picture, none asked for');
    // 1.1.0: each display its own source
    p = L.plan({ s: L.clean({ cluster: 'map', hud: 'video' }), parked: true, video: { w: 1600, h: 520 }, card: { kind: 'left' } });
    assert.deepStrictEqual(p.video.map((v) => v.target), ['hud'], 'the map on the cluster, BCS TUBE on the HUD');
    assert.ok(!p.hudCard, 'no card over the HUD\'s video');
    p = L.plan({ s: L.clean({ cluster: 'video', hud: 'map' }), parked: true, video: { w: 1600, h: 520 }, card: { kind: 'left' } });
    assert.deepStrictEqual(p.video.map((v) => v.target), ['map'], 'BCS TUBE on the cluster');
    assert.ok(p.hudCard, 'the turn card with the HUD\'s map');
    assert.deepStrictEqual(L.clean({ source: 'video', show: 'both' }).cluster + L.clean({ source: 'video', show: 'both' }).hud, 'videovideo', '1.0.x settings read');
    assert.strictEqual(L.clean({ source: 'map', show: 'cluster' }).hud, 'off', '1.0.x: cluster only');
    // 1.2.0: Cockpit+'s shape: the middle in, the panel's far sides, top and bottom out; an inset shrinks it
    // 1.2.1: taken in off the dials' numbers, a 20 px fade, windows for the cluster's side displays
    assert.ok(L.inRing(960, 400) && L.inRing(800, 500) && !L.inRing(200, 360) && !L.inRing(1730, 360) && !L.inRing(960, 60) && !L.inRing(960, 680), 'the shape');
    assert.ok(L.inRing(500, 360) && L.inRing(1370, 300), '1.3.0: no side windows (black on the car)');
    assert.ok(L.inRing(200, 360, -60, false) && !L.inRing(200, 360, 0, false), 'bigger (-60) takes its edge out');
    const ru = L.ringUniforms(L.RING_RECT, 0);
    assert.deepStrictEqual(ru.u_feather, [20], 'a 20 px fade');
    assert.strictEqual(L.clean({}).sides, false, 'no side windows');
    assert.strictEqual(L.clean({}).edge, 'tight', 'a tight edge by default');
    p = L.plan({ s: L.clean({ cluster: 'video', hud: 'video' }), parked: true, video: { w: 1600, h: 520 }, targets: 'hud:480x240' });
    assert.deepStrictEqual(p.video.map((v) => v.target), ['map', 'hud'], 'parked: on the map slot and the HUD');
    assert.ok(p.video[1].rect.w <= 480 && p.video[1].rect.h <= 240, 'fitted into the F Series HUD');
    assert.ok(p.wantVideo, 'the picture asked of BCS TUBE');
    p = L.plan({ s: L.clean({ size: 'full' }), locked: true, card: { kind: 'left' } });
    assert.ok(!p.full && !p.hudCard, 'locked: nothing');
    assert.deepStrictEqual(L.fullRect({ full: { x: 5000, y: -3, w: 10, h: 99999 } }), { x: 1600, y: 0, w: 320, h: 720 }, 'layout.json kept sane');
    // the HUD's size and place (BCS NAV's HUD page): the picture's box and the card follow it, always inside the HUD
    const hud = { w: 800, h: 480 };
    assert.deepStrictEqual(L.hudBox(hud, {}), { x: 0, y: 0, w: 800, h: 480 }, 'standard: the whole HUD');
    assert.deepStrictEqual(L.hudBox(hud, { hud_pct: 50 }), { x: 200, y: 120, w: 400, h: 240 }, '50 %: centred');
    assert.deepStrictEqual(L.hudBox(hud, { hud_pct: 50, hud_x: 60, hud_y: -40 }), { x: 260, y: 80, w: 400, h: 240 }, 'moved');
    assert.deepStrictEqual(L.hudBox(hud, { hud_pct: 50, hud_x: 400, hud_y: 400 }), { x: 400, y: 240, w: 400, h: 240 }, 'kept inside');
    assert.strictEqual(L.clean({ hud_pct: 10 }).hud_pct, 30, 'at least 30 %');
    assert.strictEqual(L.clean({ hud_pct: 'x' }).hud_pct, 0, 'junk: standard');
    const c0 = L.hudCard(hud, {}), c1 = L.hudCard(hud, { hud_x: -30, hud_y: -20 });
    assert.ok(c1.x === c0.x - 30 && c1.y === c0.y - 20, 'the HUD card moves with the HUD');
    assert.strictEqual(L.hudCard(hud, { hud_y: -400 }).y, 0, 'the card kept inside');
    assert.deepStrictEqual(L.hudCard(hud, {}), { x: 340, y: 270, w: 360, h: 56 }, '1.8.2: at the right, above BMW\'s speed and its line (y 334), seen whole (to x 682)');
    [[-110, 10], [0, 400], [-400, 60]].forEach((p) => [0, 30, 85].forEach((pct) => { const c = L.hudCard(hud, { hud_pct: pct, hud_x: p[0], hud_y: p[1] }); assert.ok(c.y + c.h <= 326, 'never on the speed'); }));
    assert.ok(L.hudCard(hud, {}).y >= 96, 'the card in the part of the HUD that shows (y 96 and below seen on the car)');
    const pv = L.plan({ s: { cluster: 'off', hud: 'video', hud_pct: 50 }, parked: true, video: { w: 1280, h: 720 }, targets: 'hud:800x480' });
    assert.deepStrictEqual(pv.video[0].rect, { x: 200, y: 128, w: 400, h: 226 }, 'BCS TUBE on the HUD at its size');
    // 1.0.3: full size inside the meter, above the bottom bar, its edges fading
    assert.ok(L.FULL.y >= 60 && L.FULL.y + L.FULL.h <= 640 && L.FULL.x >= 430 && L.FULL.x + L.FULL.w <= 1490, 'inside the meter');
    console.log('ok   layout');
    /* mgvf */
    {
        const w = 8, h = 4, src = Buffer.alloc(w * h * 3 / 2);
        for (let i = 0; i < w * h; i++) src[i] = i;
        const u = w * h; for (let i = 0; i < 8; i++) { src[u + i] = 100 + i; src[u + 8 + i] = 200 + i; }   // I420: U 4x2, V 4x2
        const o = V.outSize(w, h), out = V.toAtlas(src, w, h, 0, o, Buffer.alloc(w * h * 3 / 2));
        assert.deepStrictEqual([...out.slice(32, 40)], [100, 101, 102, 103, 200, 201, 202, 203], 'I420: a row of U then V');
        const nv = Buffer.from(src); for (let i = 0; i < 8; i++) { nv[u + 2 * i] = 100 + i; nv[u + 2 * i + 1] = 200 + i; }
        const o2 = V.toAtlas(nv, w, h, 1, o, Buffer.alloc(w * h * 3 / 2));
        assert.deepStrictEqual([...o2.slice(32, 40)], [100, 101, 102, 103, 200, 201, 202, 203], 'NV12: the pairs split');
        assert.deepStrictEqual(V.outSize(2560, 1440), { w: 1280, h: 720, step: 2 }, 'too big: halved');
        assert.deepStrictEqual(V.outSize(1602, 520), { w: 1600, h: 520, step: 1 }, 'width to a multiple of 4');
        console.log('ok   mgvf: I420 / NV12 to the atlas');
    }
    /* the service */
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clusterd-'));
    const F = (n) => path.join(dir, n);
    const r = await fakeRender(F('render.sock'));
    Object.assign(process.env, { BCS_CLUSTER_SOCK: F('ctl.sock'), BCS_CLUSTER_STATE: F('state'), BCS_CLUSTER_LAYOUT: F('layout.json'), BCS_CLUSTER_CR: F('render.sock'),
        BCS_CLUSTER_VIDEO: F('video'), BCS_CLUSTER_CARD: F('card.json'), BCS_CLUSTER_MAP_CARD: F('map-card.json'), BCS_CLUSTER_WANT: F('want'), BCS_CLUSTER_MAP_STATUS: F('map-status.json'), BCS_CLUSTER_GROUP: 'nogroup-x' });
    delete require.cache[require.resolve('../clusterd.js')];
    const { Service, OPTS } = require('../clusterd.js');
    fs.mkdirSync(F('state'));
    const svc = new Service(OPTS); svc.start();
    await until(() => r.ops('hello').length, 3000, 'hello to the renderer');
    const app = net.connect(F('ctl.sock')); let st = null, abuf = '';
    app.setEncoding('utf8'); app.on('data', (d) => { abuf += d; let i; while ((i = abuf.indexOf('\n')) >= 0) { st = JSON.parse(abuf.slice(0, i)); abuf = abuf.slice(i + 1); } });
    const say = (o) => app.write(JSON.stringify(o) + '\n');
    await until(() => st, 2000, 'status to the app');
    // a card from the guide
    const card = { kind: 'left', distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min', rgba: Buffer.alloc(360 * 56 * 4, 9).toString('base64'), compact: Buffer.alloc(360 * 34 * 4, 9).toString('base64') };
    fs.writeFileSync(F('card.json'), JSON.stringify(card));
    await until(() => r.layer((m) => m.target === 'hud' && m.kind === 'image'), 3000, 'the HUD card');
    assert.ok(st && st.guide && st.guide.road === 'Jalan Ampang', 'the card in the status');
    // the heartbeat: 200 m (from beyond 500 m) -> the HUD card's layer swells and comes back
    {
        const hud = r.layer((m) => m.target === 'hud' && m.kind === 'image');
        fs.writeFileSync(F('card.json'), JSON.stringify(Object.assign({}, card, { distance: '900 m' })));
        await sleep(1200);
        fs.writeFileSync(F('card.json'), JSON.stringify(Object.assign({}, card, { distance: '250 m', road: 'Jalan Ampang' })));
        await until(() => r.msgs.some((m) => m.op === 'set' && m.ref === hud.ref && m.sx > 1.05), 3000, 'the card beats');
        await until(() => r.lastSet(hud.ref).sx === 1, 4000, 'and rests after its impulse');
        console.log('ok   impulse: the HUD card swells once on turning amber (300 m), then rests');
    }
    // 1.6.0: full size with no map from the phone: nothing of ours on the panel, so the cluster keeps all of its own
    const tellHost = (state) => { const b = Buffer.from(JSON.stringify({ ev: 'hosting', target: 'map', into: 'panel', state: state, reason: '' })); const m = Buffer.alloc(5 + b.length); m.writeUInt32LE(b.length + 1, 0); m[4] = 0x4a; b.copy(m, 5); r.conn.write(m); };
    const mapIs = (state, reason) => fs.writeFileSync(F('map-status.json'), JSON.stringify({ ev: 'status', state: state, reason: reason || '' }));
    const panelSeen = () => r.msgs.filter((m) => m.op === 'layer' && m.target === 'panel').some((m) => r.lastSet(m.ref).visible !== 0);
    const beat = setInterval(() => say({ cmd: 'vitals', kmh: 52, right: { page: 'temps', rows: [['OIL', '90\u00b0C']] } }), 200);
    mapIs('idle', 'Waiting for the phone');
    say({ cmd: 'set', size: 'full' });
    await sleep(1500);
    assert.ok(!r.ops('host').length && !panelSeen(), 'no map: nothing on the panel, fresh values or not');
    mapIs('starting', 'waiting for the cluster renderer');
    await sleep(1300);
    assert.ok(!r.ops('host').length, 'the map tool starting: not yet');
    // the phone's map comes: the backdrop, the host, the card on the panel
    mapIs('showing');
    await until(() => r.ops('host').length, 2000, 'the map hosted');
    // 1.3.0: Cockpit+'s full view: the stream's band hosted through the renderer's dial mask, no erase layer
    assert.deepStrictEqual(r.ops('host')[0], { op: 'host', into: 'panel', target: 'map', x: 144, y: 76, w: 1632, h: 540, src_x: 0, src_y: 50, src_w: 1088, src_h: 360, shown: 1, mask_mode: 1, mask_feather: 36 });
    await new Promise((res) => setTimeout(res, 300));
    assert.ok(!r.layer((m) => m.target === 'panel' && m.kind === 'effect'), 'no erase layer over the map');
    const bg = r.layer((m) => m.target === 'panel' && m.kind === 'image' && m.iw === 8);
    assert.ok(bg, 'the black backdrop');
    const bgPx = r.msgs.find((m) => m.op === 'pixels' && m.ref === bg.ref);
    assert.ok(!bgPx || !bgPx.data || !Buffer.from(bgPx.data).some((v) => v), 'the anchor is clear: the hosted map, drawn under it, shows (1.0.1: black)');
    assert.ok(r.layer((m) => m.target === 'panel' && m.kind === 'image' && m.ih === 56), 'the card at the top of it');
    assert.ok(JSON.parse(fs.readFileSync(F('state/settings.json'))).size === 'full', 'kept');
    assert.ok(!r.layer((m) => m.target === 'panel' && m.kind === 'text'), 'asked, not live yet: no readouts');
    tellHost('live');
    await until(() => r.layer((m) => m.target === 'panel' && m.kind === 'text'), 2000, 'live: the speed and the page');
    // a jump in the map's state (it moves to the panel): nothing changes
    mapIs('idle'); await sleep(1100); mapIs('showing'); await sleep(1300);
    assert.ok(!r.ops('unhost').length, 'a short gap: kept');
    // the map goes: everything off the panel; it comes back: on again
    mapIs('idle', 'Waiting for the phone');
    await until(() => r.ops('unhost').length === 1, 5000, 'the map gone: unhosted');
    await sleep(100);
    assert.ok(!panelSeen(), 'the map gone: nothing of ours left on the panel');
    mapIs('showing');
    await until(() => r.ops('host').length === 2, 3000, 'back: hosted again');
    tellHost('live');
    const txt = r.layer((m) => m.target === 'panel' && m.kind === 'text');
    await until(() => r.lastSet(txt.ref).visible === 1, 2000, 'and the readouts');
    console.log('ok   full size: on the panel only while the phone\'s map is live');
    // BCS NAV 1.0.2: bcs-nav-map's card (the phone's guidance) wins over the guide's, with its ETA strip
    const eta = Buffer.alloc(360 * 30 * 4, 0); for (let i = 3; i < eta.length; i += 40) eta[i] = 200;
    fs.writeFileSync(F('map-card.json'), JSON.stringify(Object.assign({}, card, { road: 'Jalan Tun Razak', dist_left: '18 km', eta_h: 30, eta: eta.toString('base64') })));
    await until(() => st && st.guide && st.guide.road === 'Jalan Tun Razak' && st.guide_from === 'map', 3000, 'the map tool\'s card preferred');
    assert.strictEqual(st.guide.dist_left, '18 km', 'the distance left in the status');
    await until(() => r.layer((m) => m.target === 'panel' && m.kind === 'image' && m.ih === 30), 3000, 'the ETA strip at the bottom of full size');
    assert.ok(!r.layer((m) => m.target === 'hud' && m.ih === 30), '1.7.0: no strip on the HUD');
    fs.writeFileSync(F('map-card.json'), JSON.stringify({ kind: 'none' }));
    await until(() => st && st.guide && st.guide.road === 'Jalan Ampang' && st.guide_from === 'guide', 3000, 'no manoeuvre there: the guide\'s');
    fs.unlinkSync(F('map-card.json'));
    console.log('ok   card sources: bcs-nav-map first, the guide after; the ETA strip on the full map and the HUD');
    say({ cmd: 'set', size: 'normal' });
    await until(() => r.ops('unhost').length === 2, 2000, 'normal: unhosted');
    await sleep(100);
    assert.ok(!panelSeen(), 'normal size: nothing on the panel');
    clearInterval(beat);
    assert.strictEqual(r.lastSet(bg.ref).visible, 0, 'the backdrop hidden');
    // video: parked, frames moving -> a video layer on the map slot, frames sent, BCS TUBE asked for the picture
    say({ cmd: 'set', cluster: 'video' }); say({ cmd: 'drive', parked: true });
    let seq = 1; mgvf(F('video'), 1600, 520, seq);
    const pump = setInterval(() => { say({ cmd: 'drive', parked: true }); mgvf(F('video'), 1600, 520, ++seq); }, 70);
    await until(() => r.layer((m) => m.kind === 'video' && m.target === 'map'), 3000, 'a video layer on the map slot');
    const vl = r.layer((m) => m.kind === 'video' && m.target === 'map');
    assert.deepStrictEqual([vl.vw, vl.vh, vl.exclusive, vl.klass === undefined ? 'overlay' : vl.klass], [1600, 520, 1, 'overlay']);
    await until(() => r.frames.some((f) => f.ref === vl.ref && f.bytes === 1600 * 520 * 1.5), 3000, 'frames sent');
    await until(() => fs.existsSync(F('want')), 2000, 'video-wanted touched for bcs-youtube-d');
    await until(() => st.video === 'showing', 2000, 'the status says showing');
    // moving: hidden, the map shows again, BCS TUBE no longer asked
    clearInterval(pump);
    const pump2 = setInterval(() => { say({ cmd: 'drive', parked: false }); mgvf(F('video'), 1600, 520, ++seq); }, 70);
    await until(() => r.lastSet(vl.ref).visible === 0, 3000, 'moving: the picture hidden');
    await until(() => !fs.existsSync(F('want')), 2000, 'video-wanted gone');
    await until(() => st.video === 'parked', 2000, 'the status says parked only');
    clearInterval(pump2);
    // no heartbeat at all (the app gone): no picture either
    say({ cmd: 'drive', parked: true });
    await sleep(2800);
    assert.ok(!svc.parkedNow(), 'a stale heartbeat counts as moving');
    // the lock: everything hidden
    say({ cmd: 'set', cluster: 'map', size: 'full' });
    await until(() => r.ops('host').length >= 3, 2000, 'hosted again');
    say({ cmd: 'lock', on: true });
    await until(() => r.ops('unhost').length >= 3, 2000, 'locked: unhosted');
    const hc = r.layer((m) => m.target === 'hud' && m.kind === 'image');
    await until(() => r.lastSet(hc.ref).visible === 0, 2000, 'locked: the HUD card hidden');
    console.log('ok   service: HUD card, full size host and card, BCS TUBE parked only with its heartbeat file, the lock');
    svc.stop(); app.destroy(); r.server.close();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
