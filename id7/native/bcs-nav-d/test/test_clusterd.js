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
    let conns = 0;
    r.server = net.createServer((c) => {
        r.conn = c;
        const k = conns++ * 1000;   // a second client's refs apart
        c.on('close', () => r.msgs.push({ op: 'closed', conn: k }));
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
                    if (m.ref) m.ref += k;
                    m.conn = k;
                    if (m.op === 'status') { c.write(ev({ ev: 'status', text: r.status() })); continue; }
                    // 1.8.32: room for all apps together, as the real one: past it refused
                    if (m.op === 'layer' && r.live().size + r.others.length >= r.room) { c.write(ev({ ev: 'error', op: 'layer', ref: m.ref - k, reason: 'too many layers' })); r.refused = (r.refused || 0) + 1; continue; }
                    r.msgs.push(m);
                    if (m.op === 'hello') c.write(ev({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:800x480', host_layers: 1, host_hide: 1, render_state: 1, text: 1, preload: 1, others_fps: 1 }));
                } else if (t === 0x46) r.frames.push({ ref: body.readUInt32LE(0) + k, bytes: body.length - 14 - body.readUInt16LE(12) * 8 });
            }
        });
        c.on('error', () => {});
    });
    const ev = (o) => { const b = Buffer.from(JSON.stringify(o)); const m = Buffer.alloc(5 + b.length); m.writeUInt32LE(b.length + 1, 0); m[4] = 0x4a; b.copy(m, 5); return m; };
    r.room = 96; r.others = [];     // another app's layers: 'panel: shown'
    r.live = () => { const x = new Set(); r.msgs.forEach((m) => { if (m.op === 'layer') x.add(m.ref); if (m.op === 'drop') x.delete(m.ref); if (m.op === 'closed') Array.from(x).forEach((q) => { if (Math.floor(q / 1000) * 1000 === m.conn) x.delete(q); }); }); return x; };
    r.status = () => 'upload: cap\n' + Array.from(r.live()).map((q) => 'layer ' + q + ' text of bcs_nav on panel, overlay z 26: shown\n').join('')
        + r.others.map((o, i) => 'layer ' + (9000 + i) + ' effect of bcs_cluster_theme on panel, overlay z 41: ' + o + '\n').join('');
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
    assert.ok(p.host.mask_mode === 1 && p.host.mask_feather === 84, 'the dial mask, the wide edge');
    assert.strictEqual(L.plan({ s: L.clean({ size: 'full', edge: 'tight' }) }).host.mask_feather, 84, 'whatever was kept');
    assert.ok(p.fullCard && p.hudCard, 'cards on the full map and the HUD');
    // 1.3.1: normal size: the guide's card drawn on the map when BCS NAV Map has none; its own otherwise
    p = L.plan({ s: L.clean({}), card: { kind: 'left' }, cardFrom: 'guide' });
    assert.ok(p.mapCard && p.mapCard.y === 50 && p.mapCard.x + p.mapCard.w / 2 === 544 && p.mapEta, 'the guide\'s card on the normal map, under the M logo');
    assert.ok(L.plan({ s: L.clean({}), card: { kind: 'left' }, cardFrom: 'map' }).mapCard, '1.3.2: BCS NAV Map\'s too (it no longer draws its own)');
    assert.ok(!L.plan({ s: L.clean({ card: 'off' }), card: { kind: 'left' }, cardFrom: 'guide' }).mapCard, 'card off: none');
    // 1.8.16: ACC: the map in the left dial through mask 4, BMW's middle free; the card and arrival line over it
    p = L.plan({ s: L.clean({ size: 'acc' }), card: { kind: 'left' }, targets: 'map:1088x480,panel:1920x720' });
    assert.ok(p.host.mask_mode === 4 && p.host.rect.x + p.host.rect.w < 760 && p.host.rect.w / p.host.part.src_w === 1.5 && p.host.rect.h / p.host.part.src_h === 1.5, 'ACC: 1:1 with full size');
    assert.ok(Math.abs(p.host.rect.x + (544 - p.host.part.src_x) * 1.5 - 542) < 8, 'the phone\'s arrow in it');
    assert.ok([p.fullCard, p.fullEta].every((q) => q.x > 270 && q.x + q.w < 730 && q.y + q.h < 606) && !p.mapCard);
    assert.ok(!L.plan({ s: L.clean({ size: 'acc' }), mapLive: false }).host, 'no map: nothing');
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
    assert.strictEqual(L.clean({}).edge, 'wide', 'the wide edge');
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
    // 1.8.3: the turn and the arrival line at the right, in what the windscreen shows (x 120-682, y to 375), off the speed (x 215-346, y 328-374)
    const c0 = L.hudCard(hud, { hud_pct: 57 }), c1 = L.hudCard(hud, { hud_pct: 57, hud_x: -30, hud_y: -20 });
    assert.ok(c1.x === c0.x - 30 && c1.y === c0.y - 30, 'the HUD card moves with the HUD (and over the speed\'s line once it stands over the speed)');
    assert.strictEqual(L.hudCard(hud, { hud_y: -400 }).y, 0, 'the card kept inside');
    assert.deepStrictEqual([c0.x, c0.y, c0.w, c0.h], [370, 280, 360, 56]);
    assert.deepStrictEqual(L.hudCard(hud, {}), L.hudCard(hud, { hud_pct: 85 }), 'the biggest is the standard');
    [[0, 0], [-110, 10], [0, 400], [400, 0], [-400, 60], [-400, -60]].forEach((p) => [0, 30, 57, 85].forEach((pct) => [129, 300].forEach((turn) => [60, 164, 300].forEach((ink) => {
        const s = { hud_pct: pct, hud_x: p[0], hud_y: p[1] }, what = JSON.stringify([s, turn, ink]);
        const c = L.hudCard(hud, s, 125, turn), e = L.hudEta(hud, s, ink), end = (r) => r.x + 300 * r.k;
        assert.ok(c.y + c.h <= (end(c) - turn * c.k >= 354 ? 336 : 326), 'the turn never on the speed ' + what);
        [[c, turn], [e, ink]].forEach((q) => assert.ok(end(q[0]) <= 672 && end(q[0]) - q[1] * q[0].k >= 118, 'inside the windscreen\'s part ' + what));
        assert.ok(end(e) - ink * e.k >= 354, 'the time right of the speed ' + what);
        assert.ok(e.y + e.h * 28 / 32 <= 376, 'and over the lower edge ' + what);
    }))));
    // 1.8.33: beside BCS CLUSTER's HUD gauges (y 140 to 326): in the corner under them, whatever the card
    ['hud:800x480', 'hud:480x240'].forEach((targets) => [0, 30, 57, 85].forEach((pct) => [56, 79, 125, 200].forEach((rows) => [0, 100, 150, 230, 300].forEach((turn) => [0, 60, 175, 214, 300].forEach((ink) => [[494, 252], [466, 274], [440, 300]].forEach((co) => {
        if (!turn && !ink) return;
        const h2 = L.hudSize(targets), z = Math.min(h2.w / 800, h2.h / 480), ox = (h2.w - 800 * z) / 2, X = (v) => (v - ox) / z, Y = (v) => v / z, what = JSON.stringify([targets, pct, rows, turn, ink, co]);
        const b = L.hudSmall(h2, { hud_pct: pct, hud_x: 200, hud_y: -300 }, { hudH: rows, hudTurn: turn ? { ink: turn } : null, hudEta: ink ? { ink: ink } : null }, { x: ox + co[0] * z, y: co[1] * z });
        assert.ok(!b.hudCard === !turn && !b.hudEta === !ink, what);
        const box = (r, w) => ({ l: X(r.x + (300 - w) * r.k), r: X(r.x + 300 * r.k), t: Y(r.y), b: Y(r.y + r.h) }), T = turn && box(b.hudCard, turn), E = ink && box(b.hudEta, ink), S = 4.1;
        [T, E].forEach((q) => { if (q) assert.ok(q.r <= 670 + S && q.b <= 376 + S && q.l >= 354 - S, 'right of BMW\'s speed, in what shows ' + what + JSON.stringify(q)); });
        if (E) assert.ok(E.t >= 330 - S, 'the time under the gauges ' + what);
        if (T) assert.ok(b.tall ? T.t >= co[1] - S && T.l >= co[0] - S : T.t >= 326 - S, 'clear of the gauges, or in the coolant\'s place ' + what + JSON.stringify(T));
        if (T && E) assert.ok(b.tall ? T.b <= E.t + S : E.r <= T.l - 8, 'not on each other ' + what);
        if (rows === 56 && turn && turn <= 150 && ink <= 175) assert.ok(!b.tall, 'a plain turn leaves the coolant alone ' + what);
        if (rows > 56 && turn && !pct) assert.ok(b.tall, what);
    }))))));
    {
        const px = Buffer.alloc(360 * 56 * 4), dot = (x, y) => px.writeUInt32LE(0xffffffff, (y * 360 + x) * 4);
        for (let x = 180; x < 300; x++) for (let y = 20; y < 30; y++) if (x % 8 < 2) dot(x, y);
        const plain = L.hudPicture(px, 0, 56, 0, false), dark = L.hudPicture(px, 0, 56, 0, true), at = (p, x, y) => [...p.px.slice((y * 360 + x) * 4, (y * 360 + x) * 4 + 4)];
        assert.ok(plain.px.equals(px) && plain.ink === 116, 'no map behind: as it came');
        assert.deepStrictEqual([at(dark, 189, 25), at(dark, 184, 25), at(dark, 100, 25), at(dark, 189, 50)], [[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 0], [0, 0, 0, 0]], 'over the map: black behind the words, nothing elsewhere');
        assert.strictEqual(L.hudPicture(Buffer.alloc(360 * 24 * 4), 0, 24, 4, true), null, 'no words: no plate');
    }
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
        const all = { x: 0, y: 0, w: w, h: h, ow: w, oh: h }, out = V.toAtlas(src, w, h, 0, all, Buffer.alloc(w * h * 3 / 2));
        assert.deepStrictEqual([...out.slice(32, 40)], [100, 101, 102, 103, 200, 201, 202, 203], 'I420: a row of U then V');
        const nv = Buffer.from(src); for (let i = 0; i < 8; i++) { nv[u + 2 * i] = 100 + i; nv[u + 2 * i + 1] = 200 + i; }
        const o2 = V.toAtlas(nv, w, h, 1, all, Buffer.alloc(w * h * 3 / 2));
        assert.deepStrictEqual([...o2.slice(32, 40)], [100, 101, 102, 103, 200, 201, 202, 203], 'NV12: the pairs split');
        // 1.8.3: a 16:9 video between black bars in the centre screen's 1920x720
        const W2 = 1920, H2 = 720, big = Buffer.alloc(W2 * H2 * 3 / 2, 16);
        for (let y = 0; y < H2; y++) big.fill(150, y * W2 + 320, y * W2 + 1600);
        big.fill(90, W2 * H2, W2 * H2 * 5 / 4); big.fill(60, W2 * H2 * 5 / 4);
        assert.strictEqual(V.barsOf(big, W2, H2), 320);
        assert.strictEqual(V.barsOf(Buffer.alloc(W2 * H2 * 3 / 2, 16), W2, H2), W2, 'all black: not known');
        const wide = V.viewOf(W2, H2, 320, true), slot = V.viewOf(W2, H2, 320, false);
        assert.deepStrictEqual(wide, { x: 320, y: 148, w: 1280, h: 422, ow: 816, oh: 268 }, 'full size: its middle, no bars');
        assert.deepStrictEqual(slot, { x: 320, y: 0, w: 1280, h: 720, ow: 708, oh: 400 }, 'the slot: all of the video');
        const wa = V.toAtlas(big, W2, H2, 0, wide, Buffer.alloc(816 * 268 * 3 / 2));
        assert.ok(wa.slice(0, 816 * 268).every((v) => v === 150) && wa[816 * 268] === 90 && wa[816 * 268 + 408] === 60, 'scaled, its colours kept, no bar in it');
        [[1920, 720, 0], [1600, 520, 0], [640, 360, 0], [16, 16, 0], [2048, 2048, 100], [1920, 720, 958]].forEach((q) => [true, false].forEach((f) => {
            const v = V.viewOf(q[0], q[1], q[2], f);
            assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= q[0] && v.y + v.h <= q[1] && v.ow % 4 === 0 && v.oh % 4 === 0 && v.ow <= 816 && v.oh <= 400 && ![v.x, v.y, v.w, v.h].some((n) => n % 2), JSON.stringify([q, f, v]));
        }));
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
    assert.strictEqual(new Service(OPTS).locked, true, 'nothing drawn until the app has said that BCS opened this car');
    fs.writeFileSync(F('state/open'), '1');
    const svc = new Service(OPTS); svc.start();
    await until(() => r.ops('hello').length, 3000, 'hello to the renderer');
    const app = net.connect(F('ctl.sock')); let st = null, abuf = '';
    app.setEncoding('utf8'); app.on('data', (d) => { abuf += d; let i; while ((i = abuf.indexOf('\n')) >= 0) { st = JSON.parse(abuf.slice(0, i)); abuf = abuf.slice(i + 1); } });
    const say = (o) => app.write(JSON.stringify(o) + '\n');
    await until(() => st, 2000, 'status to the app');
    // a card from the guide
    const card = { kind: 'left', distance: '200 m', road: 'Jalan Ampang', arrival: '18:42', remaining: '12 min', rgba: Buffer.alloc(360 * 56 * 4, 99).toString('base64'), compact: Buffer.alloc(360 * 34 * 4, 9).toString('base64') };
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
    // 1.8.14: but the sides are made by now, hidden, the cluster asked to keep the panel loaded
    const onPanel = (k) => r.msgs.filter((m) => m.op === 'layer' && m.target === 'panel' && m.kind === k);
    const textSeen = () => onPanel('text').some((m) => r.lastSet(m.ref).visible !== 0), made = onPanel('text').length;
    assert.ok(made > 8 && onPanel('effect').length === 5 && !textSeen() && r.msgs.some((m) => m.preload === 1), 'made ahead, hidden: ' + made);
    mapIs('starting', 'waiting for the cluster renderer');
    await sleep(1300);
    assert.ok(!r.ops('host').length, 'the map tool starting: not yet');
    // the phone's map comes: the backdrop, the host, the card on the panel
    mapIs('showing');
    await until(() => r.ops('host').length, 2000, 'the map hosted');
    // 1.3.0: Cockpit+'s full view: the stream's band hosted through the renderer's dial mask, no erase layer
    assert.deepStrictEqual(r.ops('host')[0], { op: 'host', conn: 0, into: 'panel', target: 'map', x: 144, y: 76, w: 1632, h: 540, src_x: 0, src_y: 50, src_w: 1088, src_h: 360, shown: 1, mask_mode: 1, mask_feather: 84 });
    await new Promise((res) => setTimeout(res, 300));
    assert.ok(!onPanel('effect').some((m) => r.lastSet(m.ref).visible !== 0), 'no erase layer over the map');
    const bg = r.layer((m) => m.target === 'panel' && m.kind === 'image' && m.iw === 8);
    assert.ok(bg, 'the black backdrop');
    const bgPx = r.msgs.find((m) => m.op === 'pixels' && m.ref === bg.ref);
    assert.ok(!bgPx || !bgPx.data || !Buffer.from(bgPx.data).some((v) => v), 'the anchor is clear: the hosted map, drawn under it, shows (1.0.1: black)');
    assert.ok(r.layer((m) => m.target === 'panel' && m.kind === 'image' && m.ih === 56), 'the card at the top of it');
    assert.ok(JSON.parse(fs.readFileSync(F('state/settings.json'))).size === 'full', 'kept');
    assert.ok(!textSeen(), 'asked, not live yet: no readouts');
    tellHost('live');
    await until(textSeen, 2000, 'live: the speed and the page');
    assert.strictEqual(onPanel('text').length, made, 'none made only now');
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
    assert.deepStrictEqual([vl.vw, vl.vh, vl.exclusive, vl.klass === undefined ? 'overlay' : vl.klass], [816, 264, 1, 'overlay']);
    await until(() => r.frames.some((f) => f.ref === vl.ref && f.bytes === 816 * 264 * 1.5), 3000, 'frames sent');
    await until(() => fs.existsSync(F('want')), 2000, 'video-wanted touched for bcs-youtube-d');
    await until(() => st.video === 'showing', 2000, 'the status says showing');
    // 1.8.3: full size: hosted through the dial mask as the map, the picture from a connection of its own; the slot's dropped
    const hosts = r.ops('host').length;
    say({ cmd: 'set', size: 'full' });
    await until(() => r.layer((m) => m.kind === 'video' && m.hosted === 'map'), 3000, 'the picture in full size');
    const tv = r.layer((m) => m.kind === 'video' && m.hosted === 'map'), th = r.ops('host').pop();
    assert.ok(tv.conn !== th.conn && tv.target === 'panel' && r.ops('host').length > hosts, 'two clients: the host and the hosted');
    assert.deepStrictEqual([th.into, th.target, th.mask_mode, th.mask_feather, th.x, th.y, th.w, th.h], ['panel', 'map', 1, 84, 144, 76, 1632, 540], 'as the map');
    assert.deepStrictEqual([tv.x, tv.y, tv.w, tv.h, tv.vw, tv.vh], [144, 76, 1632, 540, 816, 268]);
    await until(() => r.frames.some((f) => f.ref === tv.ref && f.bytes === 816 * 268 * 1.5), 3000, 'its frames');
    assert.ok(r.msgs.some((m) => m.op === 'drop' && m.ref === vl.ref), 'the slot\'s video dropped, not hidden');
    // moving: hidden, the map shows again, BCS TUBE no longer asked
    clearInterval(pump);
    const pump2 = setInterval(() => { say({ cmd: 'drive', parked: false }); mgvf(F('video'), 1600, 520, ++seq); }, 70);
    await until(() => r.msgs.some((m) => m.op === 'closed' && m.conn === tv.conn), 3000, 'moving: the picture gone, its place on the display free');
    await until(() => r.ops('unhost').length === 3, 2000, 'and the cluster BMW\'s own');
    await until(() => !fs.existsSync(F('want')), 2000, 'video-wanted gone');
    await until(() => st.video === 'parked', 2000, 'the status says parked only');
    clearInterval(pump2);
    // no heartbeat at all (the app gone): no picture either
    say({ cmd: 'drive', parked: true });
    await sleep(2800);
    assert.ok(!svc.parkedNow(), 'a stale heartbeat counts as moving');
    // 1.8.31: BCS CLUSTER's gauges on: ours gone from the renderer with their fonts, the map, cards and arrival time stay
    say({ cmd: 'set', cluster: 'map', size: 'full' });
    say({ cmd: 'vitals', kmh: 0, unit: 'km/h', gear: 'P', mode: 'COMFORT', right: { page: 'power', hp: 0, rpm: 800 } });
    await until(() => svc.vit.layers && svc.vit.right.pages.power && svc.vit.gauge, 3000, 'our gauges made');
    {
        const alive = () => { const x = new Map(); r.msgs.forEach((m) => { if (m.conn) return; if (m.op === 'layer' || m.op === 'asset' || m.op === 'font') x.set(m.ref, m); if (m.op === 'drop') x.delete(m.ref); }); return Array.from(x.values()); };
        const before = alive().length, assets = () => alive().filter((m) => m.op === 'asset' && m.target === 'panel').length;
        assert.ok(assets() >= 4);
        const two = net.connect(F('ctl.sock')), hostsNow = r.ops('host').length, un = r.ops('unhost').length;
        two.on('error', () => {}); two.on('data', () => {});
        two.write(JSON.stringify({ cmd: 'cluster', on: true }) + '\n');
        await until(() => st.quiet === true && !svc.vit.layers, 2000, 'quiet');
        await sleep(60);
        assert.strictEqual(assets(), 0, 'no font or picture of ours left on the panel'); assert.ok(alive().length < before - 15);
        assert.ok(svc.hosted && r.ops('unhost').length === un, 'the map stays'); assert.ok(alive().some((m) => m.target === 'hud'), 'the HUD card stays'); assert.ok(alive().some((m) => m.op === 'layer' && m.target === 'panel' && m.z === 20), 'the turn card stays');
        // 1.8.33: its gauges on the HUD too: our card small in the corner, and back
        { const big = svc.layers.hudCard && r.ops('set').filter((m) => m.ref === svc.layers.hudCard.ref).slice(-1)[0]; assert.ok(st.beside === 1 && !st.hud_small, 'this service can');
          two.write(JSON.stringify({ cmd: 'cluster', on: true, hud: { x: 494, y: 252 } }) + '\n'); await until(() => st.hud_small === true, 2000, 'small');
          const l = r.ops('set').filter((m) => m.ref === svc.layers.hudCard.ref).slice(-1)[0]; assert.ok(l.y >= 326 && l.y + l.h <= 376 && (!big || l.h < big.h), JSON.stringify(l)); assert.strictEqual(st.hud_tall, false);
          say({ cmd: 'set', hud_card: false }); await until(() => st.hud_small === false, 2000, 'the HUD card off: the gauges alone'); say({ cmd: 'set', hud_card: true }); await until(() => st.hud_small === true, 2000, 'on');
          two.write(JSON.stringify({ cmd: 'cluster', on: true }) + '\n'); await until(() => st.hud_small === false, 2000, 'its HUD off: ours as before'); }
        // 1.8.35: its start animation first: the map, the cards and the HUD wait for it, and never for ever
        { const seen = (k) => { const l = svc.layers[k], m = l && r.lastSet(l.ref); return !!l && (!m || m.visible !== 0); }, first = (on) => two.write(JSON.stringify(Object.assign({ cmd: 'cluster', on: true }, on ? { first: true } : {})) + '\n');
          assert.ok(svc.hosted && seen('hudCard') && seen('fullTop')); first(true); await until(() => !svc.hosted && !seen('hudCard') && !seen('fullTop'), 2000, 'nothing of ours'); first(false); await until(() => svc.hosted && seen('hudCard') && seen('fullTop'), 2000, 'all back');
          svc.o.firstMs = 400; first(true); await until(() => !svc.hosted, 2000, 'waits'); await until(() => svc.hosted && seen('hudCard'), 2000, 'but not for ever'); first(false); await sleep(60); svc.o.firstMs = 20000; }
        const un2 = r.ops('unhost').length; assert.ok(un2 >= un);
        const n = r.msgs.length; for (let i = 0; i < 10; i++) { say({ cmd: 'vitals', kmh: i, unit: 'km/h', gear: 'P', mode: 'COMFORT', right: { page: 'power', hp: i, rpm: 800 } }); await sleep(20); }
        assert.ok(!r.msgs.slice(n).some((m) => m.op === 'layer' || m.op === 'uniform' || m.op === 'asset'), 'nothing drawn meanwhile');
        two.destroy();      // BCS CLUSTER gone: ours again
        await until(() => st.quiet === false && svc.vit.layers, 3000, 'ours again');
        svc.setQuiet({}); svc.quietAt = Date.now() - 7000; await until(() => !svc.quietBy && svc.vit.layers, 3000, 'silent for too long: ours again');
        assert.ok(hostsNow <= r.ops('host').length);
        // 1.8.32: BCS CLUSTER says on, but none of its gauges is on the display: ours; it shows: ours off again
        svc.o.absentMs = 1500;
        const three = net.connect(F('ctl.sock')); three.on('error', () => {}); three.on('data', () => {});
        const again = setInterval(() => three.write(JSON.stringify({ cmd: 'cluster', on: true }) + '\n'), 500);
        r.others = Array(57).fill('hidden');
        await until(() => st.quiet === true && !svc.vit.layers, 2000, 'quiet at first');
        await until(() => st.quiet === false && svc.vit.layers, 5000, 'it shows nothing: ours');
        r.others = Array(57).fill('shown');
        await until(() => st.quiet === true && !svc.vit.layers, 3000, 'it shows: ours off');
        // off, but kept loaded: its layers and ours are too many. What shows is whole, the next page is not made ahead
        r.others = Array(68).fill('hidden'); r.refused = 0; svc.hosting = { state: 'live', reason: '' }; svc.push();   // (the renderer's first connection said so)
        clearInterval(again); three.destroy();
        const feed = setInterval(() => say({ cmd: 'vitals', kmh: 40, unit: 'km/h', gear: 'D3', mode: 'COMFORT', right: { page: 'power', hp: 5, rpm: 900 } }), 100);
        const whole = () => { const l = svc.vit.layers, p = svc.vit.right.pages.power, live = r.live(), ref = (x) => typeof x === 'number' ? x : x.ref; return !!l && !!p && Object.keys(l).every((k) => live.has(ref(l[k]))) && Object.keys(p).every((k) => live.has(ref(p[k]))); };
        await until(() => r.refused > 0 && svc.vit.lean && whole(), 4000, 'refused, then whole');
        await sleep(600); const n0 = r.refused; await sleep(1500);
        assert.ok(whole() && r.refused === n0, 'and it stays: nothing asked again and again');
        assert.deepStrictEqual(Object.keys(svc.vit.right.pages), ['power']);
        assert.ok(Object.keys(svc.layers).every((n) => r.live().has(svc.layers[n].ref)), 'the turn cards too');
        r.others = [];      // it is gone: the next page ahead again
        await until(() => !svc.vit.lean && Object.keys(svc.vit.right.pages).length === 2 && whole(), 4000, 'room again');
        // no room even for what shows: asked again only once there is
        r.others = Array(90).fill('hidden'); svc.vit.free(); svc.o.shortMs = 500; svc.apply();
        await until(() => svc.short.refs.size, 3000, 'too many'); await sleep(1200); const n1 = r.refused; await sleep(2500); assert.strictEqual(r.refused, n1, 'waits');
        r.others = []; await until(() => whole() && !svc.short.refs.size, 6000, 'whole once there is room');
        clearInterval(feed);
        console.log('ok   service: BCS CLUSTER on but not showing: our gauges; little room in the renderer: what shows is whole');
        console.log('ok   service: BCS CLUSTER on: our gauges and their memory gone, map and cards stay, back by themselves');
    }
    // the lock: everything hidden
    say({ cmd: 'set', cluster: 'map', size: 'full' });
    await until(() => r.ops('host').pop().conn === 0 && st.full !== 'off', 2000, 'hosted again');
    say({ cmd: 'lock', on: true });
    await until(() => !fs.existsSync(F('state/open')), 2000, 'locked at the next start too');
    await until(() => r.ops('unhost').length >= 4, 2000, 'locked: unhosted');
    const hc = r.layer((m) => m.target === 'hud' && m.kind === 'image');
    await until(() => r.lastSet(hc.ref).visible === 0, 2000, 'locked: the HUD card hidden');
    console.log('ok   service: HUD card, full size host and card, BCS TUBE parked only with its heartbeat file, the lock');
    svc.stop(); app.destroy(); r.server.close();
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
