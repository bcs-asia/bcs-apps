// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS's lock (bcs_lock.js, store_lock.js, lock_page.js): the same in every app; closed without an activated BCS Store; kept over a restart.
 *   node tools/test_lock.js                     the lock itself; also on the car's Node 8
 *   node tools/test_lock.js <id7|id8>           and BCS TUBE's built app: what it draws and sends while locked (SHOTS=<folder>: pictures) */
const assert = require('assert'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const R = path.join(__dirname, '..');
const APPS = ['id7/apps/bcs_nav', 'id7/apps/bcs_cluster_theme', 'id7/apps/bcs_youtube', 'id8/apps/bcs_youtube'].filter((a) => fs.existsSync(path.join(R, a)));   // (an app that is not public yet is not in the public repository)
const read = (a, f) => fs.readFileSync(path.join(R, a, f), 'utf8');
const { Lock } = require(path.join(R, APPS[0], 'bcs_lock')), { StoreLock, FEED_BASE } = require(path.join(R, APPS[0], 'store_lock'));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'lock-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms, what) => { const e = Date.now() + ms; while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(10); } };

const STORE = { id: 'bcs_store', source: 'pub', installed: '3.5.5' }, OTHER = { id: 'bcs_nav', source: 'apps', installed: '1.0.0' };
const PUB = { id: 'pub', type: 'github', label: 'bcs-asia/app-store', status: 'ok' };
const feed = (o) => Object.assign({ id: 'f', type: 'https', label: FEED_BASE + '?id=a&v=3', status: 'ok' }, o);
const state = (sources, components) => ({ type: 'state', sources, components });
const LOCKED = { id: 'bcs-remote-lock', source: 'f' };
const S = { open: state([PUB, feed()], [STORE, OTHER]), locked: state([PUB, feed()], [STORE, LOCKED]), nostore: state([PUB, feed()], [Object.assign({}, STORE, { installed: null }), OTHER]) };

async function server(sock) {
    const s = { conns: [], total: 0, now: null };
    s.srv = net.createServer((c) => { s.total++; s.conns.push(c); c.on('error', () => {}); c.on('close', () => { s.conns = s.conns.filter((x) => x !== c); }); if (s.now) c.write(JSON.stringify(s.now) + '\n'); });
    await new Promise((r) => s.srv.listen(sock, r));
    s.say = (st) => { s.now = st; s.conns.forEach((c) => c.write(JSON.stringify(st) + '\n')); };
    return s;
}

async function unit() {
    ['bcs_lock.js', 'store_lock.js'].forEach((f) => APPS.forEach((a) => assert.ok(read(a, f) === read(APPS[0], f), a + '/' + f + ' is the same file')));
    assert.ok(read('id7/apps/bcs_youtube', 'lock_page.js') === read('id8/apps/bcs_youtube', 'lock_page.js'));

    const make = (dir, o) => new StoreLock(Object.assign({ dir, version: '1.0.0', goneMs: 60 }, o));
    const after = (st, was) => { const d = tmp(), l = make(d); if (was) l.onState(was); l.onState(st); l.stop(); return [l.locked(), l.lock.why()]; };
    let l = make(tmp());
    assert.deepStrictEqual([l.locked(), l.lock.why()], [true, 'wait'], 'closed before any answer');
    assert.strictEqual(after(S.open)[0], false, 'a Store and BCS\'s answer: open');
    assert.deepStrictEqual(after(S.locked), [true, 'locked']);
    assert.deepStrictEqual(after(S.nostore), [true, 'nostore'], 'no BCS Store on the car, whatever the feed says');
    assert.strictEqual(after(state([PUB], [STORE]))[0], true, 'a Store that has no feed (not activated): closed');
    ['error', 'checking', 'unknown'].forEach((status) => {
        assert.strictEqual(after(state([PUB, feed({ status })], [STORE]))[0], true, status + ': not an answer');
        assert.strictEqual(after(state([PUB, feed({ status })], [STORE]), S.open)[0], false, status + ' after open (no internet): still open');
        assert.strictEqual(after(state([PUB, feed({ status })], [STORE]), S.locked)[0], true, status + ' after locked: still locked');
    });
    assert.strictEqual(after(state([PUB, feed({ label: FEED_BASE + '.example.com/x' })], [STORE]))[0], true, 'another address that begins like BCS\'s');
    assert.strictEqual(after(state([PUB, feed({ type: 'github' })], [STORE]))[0], true);
    assert.strictEqual(after(state([PUB, feed()], [STORE, Object.assign({}, LOCKED, { source: 'pub' })]))[0], false, 'only the feed can lock');
    assert.strictEqual(after(state([PUB, feed()], [Object.assign({}, STORE, { id: 'bcs_store_dev' })]))[0], false, 'BCS STORE DEV is a BCS Store');
    assert.strictEqual(after(state([feed()], [{ id: 'robertn_store', installed: '1' }]))[0], true, 'another store is not');
    assert.deepStrictEqual(after(state([Object.assign({}, PUB, { status: 'error' }), feed()], [OTHER]), S.open), [false, 'wait'], 'its source not read: not taken for removed');

    // a Store that is away for a moment (it updates itself), and one that is gone
    let d = tmp(); l = make(d); l.onState(S.open); l.onState(S.nostore); assert.strictEqual(l.locked(), false); l.onState(S.open); await sleep(120);
    assert.strictEqual(l.locked(), false, 'back in time'); l.onState(S.nostore); await sleep(120); assert.strictEqual(l.locked(), true, 'gone: locked');
    assert.strictEqual(make(d).locked(), true, 'after a restart too'); l.onState(S.open); assert.strictEqual(make(d).locked(), false); l.stop();
    d = tmp(); l = make(d); l.onState(S.locked); assert.deepStrictEqual([make(d).locked(), make(d).lock.why()], [true, 'locked'], 'the lock is kept'); l.stop();

    // the ten taps: once for each version
    for (let i = 0; i < 9; i++) assert.strictEqual(l.tap(), false);
    assert.strictEqual(l.tap(), true); assert.strictEqual(make(d).locked(), false); assert.strictEqual(make(d, { version: '1.0.1' }).locked(), true, 'an update ends it');
    fs.writeFileSync(path.join(d, 'lock-override'), '1'); assert.strictEqual(make(d).locked(), true, 'the old "for good" marker counts no more');
    assert.ok(new Lock({ dir: path.join(tmp(), 'no', 'folder'), version: '1' }).wanted());

    // over the updater's socket: open, it lets go of it; locked, it stays on for the unlock
    const sock = path.join(tmp(), 'u.sock'), u = await server(sock); u.now = S.locked;
    const said = []; l = make(tmp(), { socket: sock, againMs: 80 }); l.on('change', (on) => said.push(on)); l.start();
    await until(() => l.lock.why() === 'locked', 2000, 'locked'); await sleep(200); assert.strictEqual(u.conns.length, 1, 'stays on');
    u.say(S.open); await until(() => !l.locked(), 2000, 'open'); await until(() => u.conns.length === 0, 1000, 'let go');
    u.now = S.locked; await until(() => l.locked(), 2000, 'asked again'); assert.deepStrictEqual(said, [true, false, true]); l.stop(); u.srv.close();
    // two updaters on the car (another Store keeps its own): BCS Updater's word counts; without it, or mute, the car's
    const D = tmp(), carSock = path.join(D, 'car.sock'), ownSock = path.join(D, 'own.sock'), car = await server(carSock); car.now = S.locked;
    const two = (dir) => make(dir || tmp(), { socket: carSock, ownSocket: ownSock, againMs: 60, retryMs: 30 });
    l = two(); l.start(); await until(() => l.lock.why() === 'locked', 2000, 'no BCS Updater: the car\'s'); l.stop();
    let own = await server(ownSock); own.now = S.open;
    l = two(); l.start(); await until(() => !l.locked(), 2000, 'BCS Updater\'s word'); const asked = car.total; await sleep(250);
    assert.strictEqual(car.total, asked, 'the other is not asked'); assert.strictEqual(l.locked(), false);
    own.srv.close(); own.conns.forEach((c) => c.destroy()); if (!fs.existsSync(ownSock)) fs.writeFileSync(ownSock, '');       // gone, its socket file left behind
    await until(() => l.lock.why() === 'locked' && l.locked(), 2000, 'gone: the car\'s'); l.stop();
    try { fs.unlinkSync(ownSock); } catch (e) { /* went with its server */ }
    own = await server(ownSock); l = two(); l.start();      // takes connections, says nothing
    await until(() => l.lock.why() === 'locked', 2000, 'mute: the car\'s'); l.stop(); own.srv.close(); car.srv.close();
    console.log('ok   the lock: closed without an activated BCS Store, kept over restarts and without internet (' + process.version + ')');
}

async function tube(id) {
    const stage = path.join(R, id, 'dist', id === 'id8' ? 'bcs_youtube8' : 'bcs_youtube');
    assert.ok(fs.existsSync(path.join(stage, 'source', 'javascript', 'app.js')), 'build BCS TUBE first: ' + stage);
    const dir = tmp(), F = (n) => path.join(dir, n), u = await server(F('u.sock')); u.now = S.nostore;
    const got = []; let conn = null;
    const daemon = net.createServer((c) => { conn = c; let b = ''; c.setEncoding('utf8'); c.on('error', () => {}); c.on('data', (x) => { b += x; let i; while ((i = b.indexOf('\n')) >= 0) { got.push(JSON.parse(b.slice(0, i))); b = b.slice(i + 1); } }); });
    await new Promise((r) => daemon.listen(F('ctl.sock'), r));
    Object.assign(process.env, { BCS_UPDATER_SOCK: F('u.sock'), MGU_YT_SOCKET: F('ctl.sock'), MGU_YT_VIDEO: F('video'), MGU_RENDERD_FILE: F('stream.bin'), MGU_RT_SPLASH_MS: '0' });
    const { headUnit } = require(path.join(R, id, 'kit', 'tools', 'hu-stub'));
    const hu = headUnit(stage, { dataDir: dir, fresh: true, image: () => Promise.resolve(), log: { info() {}, warn() {}, debug() {}, error(m, e) { throw e || new Error(m); } } }), disp = hu.display;
    const pres = disp.present.bind(disp); disp.present = (n, cv, si) => { hu.lastCv = cv; return pres(n, cv, si); };
    hu.ctx.signals = { watch: async () => ({}), proxy: async (i) => ({ i }), set: async () => {}, call: async () => Promise.reject(new Error('no')), on: async () => {} };
    const { Recorder, play } = require(path.join(hu.kitDir, 'record')), { Canvas } = require(path.join(hu.kitDir, 'canvas')), strs = [], rText = Recorder.prototype.text;
    Recorder.prototype.text = function (s) { strs.push(String(s)); return rText.apply(this, arguments); };
    disp.gpu.touch = true;
    hu.start(); if (disp._place) disp._place();
    await hu.ui.open('VIEW');
    const page = async (re, what) => { const e = Date.now() + 4000; for (;;) { strs.length = 0; await hu.loopFn(); if (strs.length && re.test(strs.join(' | '))) return strs.join(' | '); if (Date.now() > e) throw new Error(what + ': ' + strs.join(' | ')); await sleep(60); } };
    const shot = (n) => { if (!process.env.SHOTS) return; const s = hu.lastCv, c = new Canvas(s.w, s.h + ((disp.place && disp.place.extra) || 0)); play(s.words(), c); fs.writeFileSync(path.join(process.env.SHOTS, id + '-' + n + '.png'), c.png()); };
    await page(/BCS Store is not installed/, 'no Store'); shot('nostore');
    await until(() => got.some((m) => m.cmd === 'status'), 3000, 'the service there');
    conn.write(JSON.stringify({ ev: 'auth', state: 'signed_in' }) + '\n');
    await sleep(700);
    assert.deepStrictEqual(disp.pageTargets.map((t) => t.key), ['lock:logo'], 'nothing else to press');
    const only = ['hello', 'status', 'auth_status', 'stop', 'video', 'remote', 'auto_download'], bad = () => got.filter((m) => only.indexOf(m.cmd) < 0 || m.on === true || m.max > 0);
    assert.deepStrictEqual(bad(), [], 'nothing asked of the service while locked');
    u.say(S.locked); await page(/Locked by BCS/, 'not activated'); shot('locked');
    assert.deepStrictEqual(bad(), []);
    u.say(S.open); await until(() => bad().length, 4000, 'open: the app works');
    strs.length = 0; await sleep(300); await hu.loopFn(); assert.ok(!/Locked by BCS/.test(strs.join()), 'its own page');
    console.log('ok   BCS TUBE ' + id + ': locked, it draws the lock page alone and asks nothing of its service; opened, it works at once');
}

unit().then(() => (process.argv[2] ? tube(process.argv[2]) : null)).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
