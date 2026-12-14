'use strict';
/**
 * test_sim.js - BCS MGU Simulator end to end, without a browser: starts sim.js on a free port, builds and runs BCS
 * TUBE for iDrive 7 and for iDrive 8 from this repository, and checks that the app draws through the fake renderer,
 * that a tap and the controller reach it, and that a package file imports and runs.
 *
 *   node tools/mgu-sim/test/test_sim.js          (needs python3 for kit/tools/build.py)
 */
const http = require('http');
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { spawn } = require('child_process');

const PORT = 18000 + Math.floor(Math.random() * 2000);
const SIM = path.join(__dirname, '..', 'sim.js'), REPO = path.join(__dirname, '..', '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const req = (method, p, body, raw) => new Promise((resolve, reject) => {
    const data = raw || (body ? Buffer.from(JSON.stringify(body)) : null);
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: data ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json', 'Content-Length': data.length } : {} }, (res) => {
        const parts = []; res.on('data', (d) => parts.push(d));
        res.on('end', () => { const t = Buffer.concat(parts).toString(); let j; try { j = JSON.parse(t); } catch (e) { j = t; } res.statusCode >= 400 ? reject(new Error(p + ': ' + (j.error || t))) : resolve(j); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
});
// the event stream: frames counted, the last one kept
function events() {
    const ev = { frames: 0, last: null, logs: [] };
    http.get({ host: '127.0.0.1', port: PORT, path: '/api/events' }, (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
                const block = buf.slice(0, i); buf = buf.slice(i + 2);
                const type = (/^event: (.*)$/m.exec(block) || [])[1], data = (/^data: (.*)$/m.exec(block) || [])[1];
                if (!type || !data) continue;
                const m = JSON.parse(data);
                if (type === 'frame' && m.png) { ev.frames++; ev.last = m; }
                if (type === 'log') ev.logs.push(m);
            }
        });
    });
    return ev;
}
async function until(fn, ms, what) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (await fn()) return; await sleep(100); }
    throw new Error('timed out: ' + what);
}
const ok = (s) => console.log('ok   ' + s);

async function main() {
    const sim = spawn(process.execPath, [SIM, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; sim.stdout.on('data', (d) => { out += d; });
    try {
        await until(() => /Simulator: http/.test(out), 10000, 'simulator up');
        const ev = events();
        const { apps } = await req('GET', '/api/apps');
        assert.ok(apps.find((a) => a.key === 'repo:id7/bcs_youtube') && apps.find((a) => a.key === 'repo:id8/bcs_youtube'), 'both BCS TUBE folders listed');
        ok('the repository\'s apps are listed');

        for (const car of ['ID7', 'ID8']) {
            await req('POST', '/api/car', { car });
            const n0 = ev.frames;
            await req('POST', '/api/launch', { key: 'repo:' + car.toLowerCase() + '/bcs_youtube' });
            await until(() => ev.frames > n0 && ev.last && ev.last.place, 60000, car + ' frame');
            const s = await req('GET', '/api/state');
            assert.ok(s.renderer && s.renderer.connected, car + ': the app connected to the fake renderer');
            const pl = ev.last.place;
            if (car === 'ID7') assert.deepStrictEqual([pl.x, pl.y, pl.w, pl.h], [0, 0, 1920, 720], 'ID7: full screen');
            else assert.deepStrictEqual([pl.x, pl.y, pl.w, pl.h], [0, 76, 2880, 764], 'ID8: the app area under the status strip');
            const png = Buffer.from(ev.last.png, 'base64');
            assert.strictEqual(png.readUInt32BE(16), pl.w, car + ': frame as wide as the surface');
            ok(car + ': BCS TUBE draws ' + pl.w + 'x' + pl.h + ' at ' + pl.x + ',' + pl.y + ' (' + ev.last.ms + ' ms a frame)');
            // the mock service's Home feed fills the page: later frames differ from the first
            const first = ev.last.png;
            await until(() => ev.last.png !== first, 15000, car + ' page fills');
            ok(car + ': the page fills from the mock service');
            // a tap and the controller reach the app (it draws again)
            let n = ev.frames;
            await req('POST', '/api/input', { type: 'touch', phase: 1, x: pl.x + pl.w * 0.4, y: pl.y + pl.h * 0.3 });
            await req('POST', '/api/input', { type: 'touch', phase: 3, x: pl.x + pl.w * 0.4, y: pl.y + pl.h * 0.3 });
            await until(() => ev.frames > n, 8000, car + ' tap redraw');
            ok(car + ': a tap reaches the app');
            // the controller: the app's focus moves (it draws again). (iDrive 8: BCS TUBE speaks IterioDev's dialect, where
            // the HMI keeps the controller, as on the car: touch only)
            if (car === 'ID7') {
                await sleep(800);
                n = ev.frames;
                for (let k = 0; k < 3; k++) { await req('POST', '/api/input', { type: 'ccu', action: k % 2 ? 'left' : 'right' }); await sleep(150); }
                await until(() => ev.frames > n, 8000, car + ' controller redraw');
                ok(car + ': the controller reaches the app');
            }
            // MENU: the HMI takes the screen back, the app goes to the background
            await req('POST', '/api/input', { type: 'hmi', a: 'home' });
            await until(async () => !(await req('GET', '/api/state')).screens.length, 5000, car + ' home');
            ok(car + ': MENU leaves the app');
        }

        // a package file: the ID7 build's .mgu, as a Store download would be
        const pkg = fs.readdirSync(path.join(REPO, 'id7', 'dist')).find((f) => /\.mgu$/.test(f));
        if (pkg) {
            const r = await req('POST', '/api/import?name=' + encodeURIComponent(pkg), null, fs.readFileSync(path.join(REPO, 'id7', 'dist', pkg)));
            assert.strictEqual(r.app.hmi, 'ID7');
            await req('POST', '/api/car', { car: 'ID7' });
            const n0 = ev.frames;
            await req('POST', '/api/launch', { key: r.app.key });
            await until(() => ev.frames > n0, 30000, 'imported package frame');
            ok('a package file imports and runs (' + pkg + ')');
            await req('POST', '/api/remove', { key: r.app.key });
        }
        const errs = ev.logs.filter((l) => l.l === 'error' && !/settings screen|SOME\/IP/.test(l.s));
        assert.deepStrictEqual(errs.map((e) => e.s), [], 'no errors in the log');
        console.log('sim: all checks pass');
    } finally {
        sim.kill();
    }
}
main().catch((e) => { console.error(e); process.exit(1); });
