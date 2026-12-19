// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* Runs the cluster's own scene.js against fake_render.js with made-up values and writes what it sent: one log a run.
 *   node record.js <out dir>      -> sport-nav.json ... each { log, marks } for shoot.py */
const fs = require('fs'), path = require('path'), os = require('os');
const A = path.join(__dirname, '..', '..', 'apps', 'bcs_cluster_theme');
const { ClusterScene, ART } = require(path.join(A, 'scene'));
const M = require(path.join(A, 'model'));
const fake = require('./fake_render');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { const e = Date.now() + 8000; while (!fn()) { if (Date.now() > e) throw new Error('timed out: ' + what); await sleep(5); } };
// a made-up album picture
const art = Buffer.alloc(ART * ART * 4);
for (let y = 0; y < ART; y++) for (let x = 0; x < ART; x++) { const i = (y * ART + x) * 4, r = Math.hypot(x - 230, y - 150), k = r < 95 ? 1 : 0, w = Math.sin((x + y * 2) / 26) * 14; art[i] = k ? 250 : 40 + y / 4 + w; art[i + 1] = k ? 150 + (y - 60) / 3 : 30 + x / 9 + w; art[i + 2] = k ? 90 : 90 + y / 5 + w; art[i + 3] = 255; }
const D = { fresh: true, moving: true, speed: 128, speedUnit: 'km/h', gear: 'S4', mode: 'sport', rpm: 5200, oilC: 104, coolantC: 92, gearboxC: 88, kw: 212, oil: 104, coolant: 92, gearbox: 88, tempUnit: '\u00b0C', power: 288, powerUnit: 'PS', gLat: 0.62, gLong: -0.34, gOk: true, peak: 1.04 };
const MEDIA = { title: 'Midnight Drive', artist: 'BCS Sample Artist', plain: true, pos: 84, dur: 225, art: { id: 'a', px: art } };

async function run(out, theme, page, o) {
    o = o || {};
    const sock = path.join(os.tmpdir(), 'bcs-preview-' + process.pid + '.sock'), f = await fake.start(sock), marks = {};
    const red = o.redline || 7000, d = Object.assign({}, D, o.d);
    const s = new ClusterScene({ theme, page, redline: red, shift: M.shiftAt(red), socket: sock, log: { info() {}, warn: (m) => console.log('  warn ' + m) } });
    const nav = { live: o.live !== false, msg: 'NO PHONE MAP', sub: 'Start CarPlay or Android Auto navigation', card: null };
    s.on('intro', () => { marks.intro = f.now(); });
    s.update(d, MEDIA, nav); s.show(true);
    await until(() => s.state === 'shown', 'shown');
    s.update(d, MEDIA, nav); s.rpm(d.rpm); if (page === 'g') s.g(d.gLat, d.gLong);
    await sleep(700);
    marks.shown = f.now();
    if (o.then) await o.then(s, f, marks, sleep);
    s.close(); f.close();
    const log = f.log.filter((e) => !e.gone).map((e) => e.px ? { t: e.t, frame: e.frame, px: e.px.toString('base64') } : e);
    fs.writeFileSync(path.join(out, theme + '-' + page + (o.name || '') + '.json'), JSON.stringify({ log, marks }));
    console.log(theme, page, o.name || '', JSON.stringify(marks), log.length + ' messages');
}
(async () => {
    const out = process.argv[2];
    fs.mkdirSync(out, { recursive: true });
    await run(out, 'sport', 'nav'); await run(out, 'sport', 'media'); await run(out, 'sport', 'g');
    await run(out, 'apex', 'g'); await run(out, 'linear', 'media'); await run(out, 'track', 'nav');
    await run(out, 'track', 'g', { name: '-shift', d: { rpm: 6900, gear: 'M3', speed: 117 } });
    await run(out, 'sport', 'nav', { name: '-parked', live: false, d: { moving: false, speed: 0, gear: 'P', rpm: 750, mode: 'comfort', power: 8, kw: 6 } });
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
