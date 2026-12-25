// BCS NAV 1.8.0: full size's right side (apps/bcs_nav/right.js): decoding, the BC button, the pages, the cover
'use strict';
const assert = require('assert');
const path = require('path');
const zlib = require('zlib');
const A = path.join(__dirname, '..', '..', 'apps', 'bcs_nav');
const R = require(path.join(A, 'right.js'));
assert.strictEqual(R.tempOf(138), 90, 'the car\'s 138 is 90 C');
assert.strictEqual(R.tempOf(255), null);
assert.strictEqual(R.torqueOf(2047), 0);
assert.strictEqual(R.torqueOf(4095), null);
assert.strictEqual(R.rpmOf(24000), 6000);
assert.ok(Math.abs(R.hpOf(750, 5700) - 600.3) < 1, '750 Nm at 5700 rpm: about 600 hp');
assert.deepStrictEqual([1, 2, 4, 5, 7, 10, 0, 99, 'SPORT_PLUS', 'COMFORT', '5', null].map(R.modeOf), ['SPORT', 'SPORT PLUS', 'COMFORT', 'COMFORT PLUS', 'ECO PRO', 'ADAPTIVE', '', '', 'SPORT PLUS', 'COMFORT', 'COMFORT PLUS', '']);
assert.strictEqual(R.hpOf(-40, 3000), 0, 'overrun: 0');
assert.deepStrictEqual([24, 350, 2400].map((x) => R.pressureText(R.pressureOf(x)) + R.pressureOf(x).unit), ['2.4bar', '35psi', '240kPa']);
assert.strictEqual(R.pressureOf(65535), null);
assert.strictEqual(R.tyreTempOf(72, false), '32\u00b0C');

// 1.8.4: the power page's hold: 1 s at the highest, then down evenly, up again at once
{
    const run = (h, f, a, b) => { let v; for (let t = a; t <= b; t += 50) v = h.feed(f(t), 400, t); return v; };
    let h = new R.Hold();
    assert.strictEqual(run(h, (t) => t / 5, 0, 1500), 300, 'up with the reading');
    assert.strictEqual(run(h, () => 20, 1550, 2500), 300, 'dropped: still the highest at 1 s');
    assert.strictEqual(run(h, () => 20, 2550, 3500), 200, 'then down, 100 of 400 a second');
    assert.ok(h.falling);
    assert.strictEqual(run(h, () => 150, 3550, 3700), 180, 'a push under the shown: it goes on down');
    assert.strictEqual(h.feed(190, 400, 3750), 190, 'a push over it on its way down: the new reading');
    assert.strictEqual(run(h, () => 10, 3800, 4750), 190, 'and its own second');
    assert.strictEqual(h.feed(260, 400, 4750), 260, 'over it while it stands: the new reading');
    assert.strictEqual(run(h, () => 60, 4800, 9000), 60, 'down to the reading, not under it');
    assert.strictEqual(run(h, () => 0, 9050, 9900), 60, 'a steady reading dropped: held again');
    // a reading going down more slowly than the bar: met, then followed, no steps
    h = new R.Hold(); h.feed(300, 400, 0);
    run(h, () => 200, 50, 2000);
    let last = h.v, held = 0;
    for (let t = 2050; t < 5000; t += 50) { const v = h.feed(200 - (t - 2000) / 20, 400, t); if (v === last) held++; last = v; }
    assert.ok(held === 0 && Math.abs(last - 52.5) < 1, 'followed down evenly');
    assert.strictEqual(new R.Hold().feed(null, 400, 1), null);
    h.feed(null, 400, 5000);
    assert.strictEqual(h.feed(5, 400, 5050), 5, 'lost: nothing kept');
    // late calls do not jump: the time of the hold does not count as falling
    h = new R.Hold(); h.feed(300, 400, 0);
    assert.strictEqual(h.feed(0, 400, 1200), 280);
}

/* a small PNG, for the cover */
function png(n, c) {
    const raw = Buffer.alloc((n * 4 + 1) * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) raw.set(c, y * (n * 4 + 1) + 1 + x * 4);
    const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4); d.copy(b, 8); return b; };
    const h = Buffer.alloc(13); h.writeUInt32BE(n, 0); h.writeUInt32BE(n, 4); h[8] = 8; h[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
(async () => {
    const H = {}, kept = {}, art = [];
    const ctx = { signals: { watch: async (i, inst, h) => { H[i] = h; return {}; } } };
    const settings = { get: (k) => kept[k], set: (k, v) => { kept[k] = v; } };
    let live = false;
    const r = new R.Right(ctx, null, settings, { active: () => live, onArt: (a) => { art.push(a); return true; } });
    const sel = (n) => H['de.bmw.infotainment.KombiIF'].statusKombiSelection({ statusActivationInstrumentPackBC: n });
    const spec = require(path.join(A, 'app.json')).signals;
    Object.keys(H).forEach((i) => { assert.ok(spec[i], i + ' declared'); Object.keys(H[i]).forEach((f) => assert.ok(spec[i][f], i + '.' + f + ' declared')); });

    sel(5); sel(6);
    assert.strictEqual(r.page, 'media', 'our map not up: the button is the cluster\'s alone');
    // what plays; the cover decoded only while the page is up
    const hm = H['de.bmw.infotainment.hmi.hmimediastate.HmiMediaState'];
    r.media.hmiMeta = { title: 'Shape of You', artist: 'Ed Sheeran', explicitTitle: true, album: '', trackId: 1, shape: 't' };
    r.media.time = { elapsedSec: 84, totalSec: 225, atMs: Date.now() };
    const pic = png(64, [200, 40, 30, 255]);
    hm.coverArt({ coverArtId: 7, totalSize: pic.length, offset: 0, coverArt: pic });
    await new Promise((f) => setTimeout(f, 120));
    r.now();
    assert.ok(!r.media.cover && !art.length, 'not up: nothing decoded');
    live = true;
    r.now();
    await new Promise((f) => setTimeout(f, 120));
    const m = r.now();
    assert.deepStrictEqual([m.page, m.title, m.artist, m.pos, m.dur], ['media', 'Shape of You', 'Ed Sheeran', 84, 225]);
    assert.ok(art.length === 1 && art[0].id === m.art && Buffer.from(art[0].px, 'base64').length === 372 * 372 * 3, 'the cover, once');
    r.now();
    assert.strictEqual(art.length, 1);
    r.resend(); r.now();
    assert.strictEqual(art.length, 2, 'the service came back: again');

    // 1.8.1: a cover in pieces
    const M = require(path.join(A, 'media_tracker.js')).MediaTracker, big = png(400, [20, 60, 200, 255]);
    const noisy = Buffer.concat([big, require('crypto').randomBytes(90000)]), parts = [];   // (bytes after the PNG's end are not read)
    for (let o = 0; o < noisy.length; o += 32768) parts.push({ coverArtId: 5, trackId: 1, totalSize: noisy.length, offset: o, coverArt: noisy.slice(o, o + 32768) });
    const tracker = () => { const t = new M(); t.wantCover = true; t.hmiMeta = { title: 'a', artist: 'b' }; return t; };
    let t = tracker();
    parts.forEach((c, i) => { t.feedHmiCoverArt(c, true); if (i === 1) t.feedHmiCoverArt(parts[0], true, true); });
    assert.ok(t.cover && t.coverWhy === 'ok', 'asked for again meanwhile: still whole');
    t = tracker();
    t.feedHmiCoverArt(parts[parts.length - 1], true, true);
    assert.ok(!t.cover && /^part of it came/.test(t.coverWhy), 'the last piece alone: no picture, and why');
    parts.slice(0, -1).forEach((c) => t.feedHmiCoverArt(c, true));
    assert.ok(t.cover, 'then the others: whole');
    t = tracker();
    const other = png(400, [200, 60, 20, 255]), n2 = Buffer.concat([other, Buffer.alloc(noisy.length - other.length)]);
    t.feedHmiCoverArt(parts[0], true); t.feedHmiCoverArt(parts[1], true);
    for (let o = 0; o < n2.length; o += 32768) t.feedHmiCoverArt({ coverArtId: 5, trackId: 1, totalSize: n2.length, offset: o, coverArt: n2.slice(o, o + 32768) }, true);
    assert.ok(t.cover && t.cover.d[0] > t.cover.d[2], 'another picture under the same number: the new one, not a mix');
    t = tracker();
    t.feedHmiCoverArt({ totalSize: 20, offset: 0, coverArt: Buffer.from('RIFFxxxxWEBPVP8 xxxx') }, true);
    assert.ok(/^not a JPEG or PNG: 52494646/.test(t.coverWhy));
    t._loadCoverFile('/no/such/cover.jpg', false);
    await new Promise((f) => setTimeout(f, 60));
    assert.ok(/cover\.jpg: ENOENT$/.test(t.coverWhy), 'a file that cannot be read: why');

    // 1.8.29: the media menu says "none", the player names its picture later: read again from the player, and shown
    {
        const f = path.join(require('os').tmpdir(), 'bcs-aa-' + process.pid + '.png');
        require('fs').writeFileSync(f, png(64, [200, 40, 40, 255]));
        const w = new M(), meta = (c) => ({ metadata: [{ key: 3, value: { stringValue: 'Song X' } }, { key: 5, value: { stringValue: 'Artist' } }].concat(c ? [{ key: 16, value: { stringValue: c } }] : []) });
        let reads = 0, now = meta('');
        w.wantCover = true;
        w._mpSubs = [{ inst: 'AndroidAutoMedia', sub: { proxy: { getValue: (k) => { if (k === 'currentItemMetadata') reads++; return Promise.resolve(k === 'currentItemMetadata' ? now : null); } } } }];
        w._hmiSub = { proxy: { getValue: () => Promise.resolve(null) } };
        w.feedMediaPlayerMetadata(now, Date.now(), 'AndroidAutoMedia');
        w.feedHmiCoverArt({ coverArtId: 0, totalSize: 0 });
        assert.strictEqual(w.coverWhy, 'the car says this track has none');
        now = meta(f);
        w.tick(Date.now());
        await new Promise((d) => setTimeout(d, 200));
        assert.ok(reads === 1 && w.cover && w.coverWhy === 'ok', 'the player\'s picture, after the media menu\'s "none"');
        w.tick(Date.now() + 9e6);
        assert.strictEqual(reads, 1, 'a picture is there: not asked again');
        const tr = w.coverTrace();
        assert.ok(/AndroidAutoMedia \[3, 5, 16 path\]/.test(tr) && !/Song X|Artist\b|bcs-aa/.test(tr), 'the trace: keys, no titles or names: ' + tr);
        w._cancelCoverTimers(); w._stopped = true;
        require('fs').unlinkSync(f);
    }
    // 1.8.39: a car with many Bluetooth and USB players: Android Auto's is among the 10 watched
    {
        const names = ['BrowserMedia', 'CarPlayMedia', 'InternalMusic', 'OapGenericMedia'], ins = {};
        for (const c of 'HGFEDCBA') names.push('ExternalDeviceBt' + c, 'ExternalDeviceUsb' + c);
        names.concat('AndroidAuto').forEach((n, i) => { ins[n] = i + 1; });
        const l = require(path.join(A, 'media_tracker.js')).discoverMediaPlayerInstances({ loadConfig: () => ({ instances: ins }) });
        assert.deepStrictEqual(l.slice(0, 6), ['CarPlayMedia', 'AndroidAuto', 'ExternalDeviceBtA', 'ExternalDeviceBtB', 'ExternalDeviceUsbA', 'ExternalDeviceUsbB']);
        assert.ok(l.length === 10 && l.indexOf('InternalMusic') > 0, l.join(' '));
        // no player has said that it plays: Android Auto's is asked all the same
        const n = new M(), asked = [], px = (i) => ({ inst: i, sub: { proxy: { getValue: (k) => { asked.push(i); return Promise.resolve(null); } } } });
        n._mpSubs = ['CarPlayMedia', 'AndroidAuto', 'ExternalDeviceBtA'].map(px);
        n._queryPlayerCover(); assert.deepStrictEqual(asked, ['CarPlayMedia', 'AndroidAuto']);
        n._activeMpInst = 'AndroidAuto'; n._queryPlayerCover(); assert.deepStrictEqual(asked.slice(2), ['AndroidAuto'], 'it plays: that one alone');
        // the media menu's "none" after the player's own picture: it stays; the next song without one: gone
        const f = path.join(require('os').tmpdir(), 'bcs-aa2-' + process.pid + '.png');
        require('fs').writeFileSync(f, png(64, [40, 200, 40, 255]));
        const w = new M(), md = (t, c) => ({ metadata: [{ key: 3, value: { stringValue: t } }, { key: 5, value: { stringValue: 'Artist ' + t } }].concat(c ? [{ key: 16, value: { stringValue: c } }] : []) });
        w.wantCover = true;
        w.feedMediaPlayerState(1, Date.now(), 'AndroidAuto');
        w.feedMediaPlayerMetadata(md('One', f), Date.now(), 'AndroidAuto');
        await new Promise((d) => setTimeout(d, 200));
        assert.ok(w.cover, 'the player\'s picture');
        w._coverPending = true; w.feedHmiCoverArt({ coverArtId: 0, totalSize: 0 });
        assert.ok(w._coverClearAt > 0);
        assert.ok(w.snapshot(Date.now() + 6000, false).cover, 'the menu says none, the player names it: kept');
        w.feedMediaPlayerMetadata(md('Two', ''), Date.now(), 'AndroidAuto');
        w._coverPending = true; w.feedHmiCoverArt({ coverArtId: 0, totalSize: 0 });
        assert.ok(!w.snapshot(Date.now() + 6000, false).cover, 'the next song has none: gone');
        w._cancelCoverTimers(); w._stopped = true;
        require('fs').unlinkSync(f);
    }
    // 1.8.27: CarPlay's Spotify: the player's lines are ALBUM then ARTIST, the song only in the main menu
    {
        const lines = (a, b) => ({ firstLineText: a[1], firstLineType: a[0], secondLineText: b[1], secondLineType: b[0], uiType: 1 });
        const ALB = [2, 'Ruby'], ART = [1, 'JENNIE'];
        for (const order of [[ALB, ART], [ART, ALB]]) {
            const s = new M();
            s.feedHmiMetadata(lines(order[0], order[1]));
            let n = s.snapshot(Date.now());
            assert.deepStrictEqual([n.title, n.artist], ['JENNIE', 'Ruby'], 'no song named yet: the artist, never the album as the song');
            s.feedHmiMainMenuMetadata({ firstLineText: 'JENNIE', secondLineText: 'Ruby', thirdLineText: 'ZEN' });
            n = s.snapshot(Date.now());
            assert.deepStrictEqual([n.title, n.artist, n.album], ['ZEN', 'JENNIE', 'Ruby'], 'the song, the artist, the album (' + order[0][1] + ' first)');
        }
        // the next song of the album: seen, asked for its picture; the picture kept through the car's "none"
        const s = new M(); s.wantCover = true;
        let asked = 0; s._hmiSub = { proxy: { getValue: (f) => { if (f === 'coverArt') asked++; return Promise.resolve(null); } } };
        s.feedHmiMetadata(lines(ALB, ART));
        s.feedHmiMainMenuMetadata({ firstLineText: 'JENNIE', secondLineText: 'Ruby', thirdLineText: 'ZEN' });
        const pic = png(64, [200, 40, 30, 255]);
        s.feedHmiCoverArt({ coverArtId: 1, totalSize: pic.length, offset: 0, coverArt: pic }, true);
        assert.ok(s.cover, 'the album picture');
        await new Promise((f) => setTimeout(f, 1300));   // (not the same moment as the picture)
        s.feedHmiMainMenuMetadata({ firstLineText: 'JENNIE', secondLineText: 'Ruby', thirdLineText: 'like JENNIE' });
        s.feedHmiCoverArt({ coverArtId: 0, totalSize: 0 });
        assert.strictEqual(s.snapshot(Date.now()).title, 'like JENNIE', 'the next song');
        assert.strictEqual(s.trackSinceMs, s._hmiMainAt, 'seen as a new song');
        assert.ok(s.cover && s.snapshot(Date.now() + 6000).cover, 'same album: its picture stays after the car\'s "none"');
        s.feedHmiMetadata(lines([2, 'SOLO'], ART));
        s.feedHmiMainMenuMetadata({ firstLineText: 'JENNIE', secondLineText: 'SOLO', thirdLineText: 'SOLO (Remix)' });
        s.feedHmiCoverArt({ coverArtId: 0, totalSize: 0 });
        assert.ok(!s.snapshot(Date.now() + 6000).cover, 'another album: the old picture goes');
        // tick(): no picture yet: asked again, a few times a song at most, the texts re-read
        const before = asked;
        for (let i = 0; i < 20; i++) s.tick(Date.now() + 10000 + i * 5000);
        assert.strictEqual(asked - before, 6, 'six times a song');
        s.cover = { id: 'x' }; const k = asked; s._coverAsks = 0; s.tick(Date.now() + 999999);
        assert.strictEqual(asked, k, 'a picture: not asked');
        s.stop();
        // a picture in pieces whose transfer stopped: a later re-read may start it again
        const u = new M(); u.wantCover = true; u.hmiMeta = { title: 'a', artist: 'b' };
        const big2 = png(300, [10, 200, 10, 255]), half = Math.ceil(big2.length / 2);
        u.feedHmiCoverArt({ coverArtId: 9, totalSize: big2.length, offset: 0, coverArt: big2.slice(0, half) }, true);
        u._chunkState.at -= 4000;
        u.feedHmiCoverArt({ coverArtId: 10, totalSize: big2.length, offset: 0, coverArt: big2.slice(0, half) }, true, true);
        assert.strictEqual(u._chunkState.id, '10:', 'stopped for 3 s: the re-read starts it again');
        u.feedHmiCoverArt({ coverArtId: 10, totalSize: big2.length, offset: half, coverArt: big2.slice(half) }, true, true);
        assert.ok(u.cover, 'and it comes whole');
        u.stop();
    }

    sel(8);
    assert.strictEqual(r.page, 'media', '1.8.16: the cluster\'s own change as our map comes up: not a press');
    r.liveSince -= R.SETTLE_MS + 100;
    sel(7);
    assert.strictEqual(r.page, 'power', 'a press: the next page');
    sel(7);
    assert.strictEqual(r.page, 'power', 'the same number again: nothing');
    assert.deepStrictEqual([r.now().hp, r.now().rpm, r.now().oil], [null, null, null], 'nothing known yet');
    const fes = H['de.bmw.infotainment.drivingexcitement.FES'], gas = (nm) => fes.statusActualValueTorque2({ actualValueTorqueCrankshaft: 2047 + nm * 2 });
    const rev = (n) => H['de.bmw.infotainment.vehicle.CDS'].statusEngineSpeed2({ actualValueRPMEngineCrankshaft: n * 4 });
    gas(400); rev(3000);
    const p = r.now();
    assert.deepStrictEqual([p.hp, p.pm, p.rpm, p.rf], [169, 400, 3000, 0.375]);
    assert.ok(p.pf > 0.4 && p.pf < 0.45, '400 hp at least');
    assert.deepStrictEqual([0, 320, 399, 400, 800, 999, 1010, 9999].map(R.hpTop), [400, 400, 400, 500, 900, 1000, 1200, 1400], 'the next hundred');
    gas(800); rev(6000); rev(900); gas(0);   // a peak between two pictures
    const hold = r.now();
    assert.ok(hold.hp === 674 && hold.pm === 700 && hold.rpm === 6000 && kept.peak_hp === 674 && hold.ph > 0.95 && hold.pf === 0 && hold.rh === 0.75 && hold.rf === 0.1125 && !r.falling(), 'the pedal let go: the bars are down, the highest stays, power and engine speed');
    const later = r.now(Date.now() + 1500);
    assert.ok(later.rpm < 6000 && later.rpm > 4500 && later.hp < hold.hp && later.hp > 500 && later.ph < hold.ph && later.ph > later.pf && later.pf === 0 && r.falling(), 'then both go down, the bars too');
    live = false; assert.ok(!r.falling(), 'not up: no faster sending'); live = true;
    r.hpMax = 900; assert.strictEqual(r.now().pm, 900, 'the top chosen in the app'); r.hpMax = 0;
    assert.strictEqual(r.now(Date.now() + 4000).rpm, null, 'stale: no number');
    H['de.bmw.infotainment.vehicle.CDS'].statusEngineTemperature({ temperatureEngineDrive: 137, temperatureEngineOilDrive: 138 });
    assert.deepStrictEqual([r.now().oil, r.now().water], [90, 89], 'oil and water on the same page');
    sel(9);
    const T = H['de.bmw.infotainment.vehicle.TPMS'];
    T.statusTyrePressure({ actualValuePressureTyreFLH: 24, actualValuePressureTyreFRH: 25, actualValuePressureTyreRLH: 19, actualValuePressureTyreRRH: 26 });
    T.statusTargetTyrePressure({ targetPressureTyreFLH: 24, targetPressureTyreFRH: 24, targetPressureTyreRLH: 26, targetPressureTyreRRH: 26 });
    T.statusTyreTemperature({ actualValueTemperatureTyreFLH: 72, actualValueTemperatureTyreFRH: 73, actualValueTemperatureTyreRLH: 74, actualValueTemperatureTyreRRH: 75 });
    assert.deepStrictEqual(r.now(), { page: 'tyres', unit: 'bar', t: [['2.4', '32\u00b0C', 1], ['2.5', '33\u00b0C', 1], ['1.9', '34\u00b0C', 3], ['2.6', '35\u00b0C', 1]] });
    const bar = (v) => ({ v: v, unit: 'bar' });
    assert.deepStrictEqual([[2.4, 2.4], [2.2, 2.4], [2.1, 2.4], [1.9, 2.4], [2.3, null], [2.0, null], [1.9, null], [1.6, null]].map((q) => R.tyreLevel(bar(q[0]), q[1] && bar(q[1]))), [1, 1, 2, 3, 1, 1, 2, 3], 'fine, low, very low');
    assert.deepStrictEqual([R.tyreLevel(null, bar(2.4)), R.tyreLevel({ v: 25, unit: 'psi' }, bar(2.4))], [0, 2], 'no reading; the target in another unit');
    sel(10);
    assert.strictEqual(r.page, 'gforce', 'after the tyres: the G-force');
    r.choose('media', 'the app');
    // 1.8.3: BCS TUBE's title, channel, time and picture
    const fs = require('fs'), T3 = require(path.join(A, 'tube_now.js')), dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tube-'));
    const wait = (ms) => new Promise((f) => setTimeout(f, ms));
    const say = (o) => fs.writeFileSync(path.join(dir, 'now.json'), JSON.stringify(Object.assign({ id: 'abcdefghij1', title: 'Tube song', channel: 'A channel', state: 'playing', pos: 30000, dur: 200000, at: T3.monoMs(), pic: '' }, o)));
    const tick = async () => { r.tube.readAt = 0; r.now(); await wait(40); return r.now(); };
    r.tube.dir = dir;
    r.media.playing = true; r.media.time = { elapsedSec: 10, totalSec: 225, atMs: Date.now() };
    const sent = art.length;
    assert.strictEqual((await tick()).title, 'Shape of You', 'nothing in BCS TUBE: the car\'s own');
    say({});
    let v = await tick();
    assert.deepStrictEqual([v.title, v.artist, v.art, v.pos, v.dur], ['Tube song', 'A channel', '', 30, 200], 'over the car\'s old track');
    assert.ok(/BCS TUBE/.test(r.artWhy()));
    fs.writeFileSync(path.join(dir, 'now-abcdefghij1.rgb'), Buffer.alloc(372 * 372 * 3, 9));
    say({ pic: 'abcdefghij1' });
    v = await tick();
    r.now();
    assert.ok(v.art === 'tube:abcdefghij1' && art.length === sent + 1 && art[sent].id === v.art && art[sent].w === 372 && r.artWhy() === '', 'its picture, once');
    assert.strictEqual(require(path.join(A, '..', '..', 'native', 'bcs-nav-d', 'rightside.js')).clean(v).art, v.art, 'the service takes the id whole');
    say({ state: 'paused', pic: 'abcdefghij1' });
    r.media.time = { elapsedSec: 12, totalSec: 225, atMs: Date.now() };
    assert.strictEqual((await tick()).title, 'Shape of You', 'paused there, the car plays another source: that one');
    r.media.playing = false;
    v = await tick();
    assert.deepStrictEqual([v.title, v.pos], ['Tube song', 30], 'paused, nothing else plays: it stays, its time too');
    fs.unlinkSync(path.join(dir, 'now.json'));
    assert.strictEqual((await tick()).title, 'Shape of You', 'stopped: the car\'s own again');
    fs.writeFileSync(path.join(dir, 'now.json'), '{"id":"../../etc/pw","title":"x","state":"playing"}');
    assert.strictEqual((await tick()).title, 'Shape of You', 'nonsense: not taken');
    assert.strictEqual(new R.Right(ctx, null, { get: () => 'temps', set: () => {} }, {}).page, 'power', 'the temperature page kept from before: the power page');
    r.media.stop();
    // 1.8.16: G-force, consumption and mileage, empty; what the driver chose is kept and loaded the next time
    const one = new R.Right(ctx, null, settings, { active: () => true });
    const cds2 = H['de.bmw.infotainment.vehicle.CDS2'], acc = (g) => Math.round((g * 9.80665 + 65) / 0.002), kif = H['de.bmw.infotainment.KombiIF'];
    one.choose('gforce', 'the app');
    assert.deepStrictEqual([one.now().x, one.now().g], [null, null], 'no force known yet');
    cds2.statusLongitudinalAccelerationMassCenter({ longitudinalAccelerationCentreOfGravity: acc(-0.8) });
    cds2.statusLateralAccelerationMassCenter({ lateralAccelerationCentreOfGravity: acc(0.6) });
    assert.deepStrictEqual(one.now(), { page: 'gforce', x: 0.6, y: 0.8, g: 1, max: 1 }, 'braking in a left bend: forward and to the right');
    cds2.statusLongitudinalAccelerationMassCenter({ longitudinalAccelerationCentreOfGravity: acc(0.3) });
    cds2.statusLateralAccelerationMassCenter({ lateralAccelerationCentreOfGravity: 65535 });
    assert.deepStrictEqual([one.now().y, one.now().max], [-0.3, 1], 'pulling away: back; the most kept; an invalid reading left out');
    one.choose('trip', 'the app');
    assert.deepStrictEqual(one.now().rows, [['', ''], ['', ''], ['', '']]);
    kif.statusBordcomputerAverage({ consumptionAverage1BC1: 123, consumptionAverage2BC2: 99, statusUnitOfMeasurementConsumptionBC: 1 });
    kif.statusRangeTankStatus({ range: 412, mileageKilometre: 48213 });
    assert.deepStrictEqual(one.now().rows, [['12.3', 'L/100 km'], ['412', 'km'], ['48213', 'km']]);
    assert.deepStrictEqual([[100, 4], [250, 3], [4095, 1], [100, 7]].map((q) => R.consumptionOf(q[0], q[1])), [['10.0', 'km/L'], ['25.0', 'mpg'], null, null]);
    one.choose('nope', 'x'); assert.strictEqual(one.page, 'trip', 'an unknown page: no change');
    // 1.8.20: the gear, shown as soon as the car says it
    one.next('BC button'); assert.deepStrictEqual(one.now(), { page: 'gear', gear: '' }, 'nothing said yet');
    let told = 0; one.onReading = () => { told++; };
    const box = H['de.bmw.infrastructure.VehicleInformation'], md = H['de.bmw.infotainment.misc.MDrive'];
    const drive = (s, g, o) => { box.statusGearboxDrive(Object.assign({ statusActualStageDrive: s, statusActualGearDrive: g }, o)); return one.now().gear; };
    assert.deepStrictEqual([drive('P', 'N_OR_P'), drive('R', 'R'), drive('N', 'N_OR_P'), drive('D', 'G1'), drive('D', 'G8'), drive(4, 6), drive(1, 2)], ['P', 'R', 'N', 'D1', 'D8', 'D4', 'P']);
    assert.strictEqual(told, 7, 'each at once');
    drive('D', 'G2'); md.dataDisplayGearbox({ displayProgramGearbox: 'M_MINUS_PROGRAMM' }); assert.strictEqual(one.now().gear, 'M2');
    md.dataDisplayGearbox({ displayProgramGearbox: 1 }); assert.strictEqual(one.now().gear, 'S2');
    assert.strictEqual(drive('P', 'N_OR_P'), 'P', 'parked in a program: P');
    md.dataDisplayGearbox({ displayProgramGearbox: 0 }); assert.strictEqual(drive('D', 'G3'), 'D3');
    assert.deepStrictEqual([drive('D', 'G3', { statusGearboxProgram: 'SPORT' }), drive('D', 'G3', { statusSelectorLever: 'MANUELL' }), drive('D', 'G3')], ['S3', 'M3', 'D3'], 'a program in the gearbox\'s own message, and gone with it');
    box.DataPowerTrain2({ statusGearSelectionDrive: 9 }); assert.strictEqual(one.now().gear, 'D5');
    box.DataPowerTrain2({ statusGearSelectionDrive: '_2' }); assert.strictEqual(one.now().gear, 'D2');
    box.DataPowerTrain2({ statusGearSelectionDrive: 15 }); drive('?', 99); assert.strictEqual(one.now().gear, 'D2', 'not known: the last kept');
    one.next('BC button'); assert.deepStrictEqual(one.now(), { page: 'empty' });
    await new Promise((f) => setTimeout(f, 500));
    assert.strictEqual(new R.Right(ctx, null, settings, { active: () => false }).page, 'empty', 'the next start: what the driver chose');
    one.next('BC button'); assert.strictEqual(one.page, 'media', 'round again');
    console.log('ok   app: the right side: decoding, three pages by the BC button, the cover');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
