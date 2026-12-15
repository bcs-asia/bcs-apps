// SPDX-License-Identifier: GPL-3.0-or-later
// BCS NAV: Send logs to BCS - a save, the archive cut to text, posted to the relay, the code back to the app.
'use strict';
var assert = require('assert');
var cp = require('child_process');
var fs = require('fs');
var http = require('http');
var net = require('net');
var os = require('os');
var path = require('path');
var d = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-send-'));
var saved = path.join(d, 'saved'), src = path.join(d, 'src');
fs.mkdirSync(saved); fs.mkdirSync(path.join(src, 'woc'), { recursive: true });
fs.writeFileSync(path.join(src, 'woc', 'status.json'), '{"state":"error","reason":"cluster renderer not reachable"}');
fs.writeFileSync(path.join(src, 'woc', 'bcs-nav-map.log'), new Array(20000).join('line of the map log\n') + 'THE LAST LINE\n');
fs.writeFileSync(path.join(src, 'woc', 'core.bin'), Buffer.alloc(3000));
var collect = path.join(d, 'collect.sh');
fs.writeFileSync(collect, '#!/bin/sh\nf="$2/woc-logs-20261215T050000Z.tar.gz"\ntar -czf "$f" -C ' + JSON.stringify(src) + ' woc\necho "$f"\n');
var got = null;
var relay = http.createServer(function (req, res) {
    var b = '';
    req.on('data', function (x) { b += x; });
    req.on('end', function () { got = JSON.parse(b); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"id":"NAV42"}'); });
});
relay.listen(0, '127.0.0.1', function () {
    var sock = path.join(d, 'logs.sock');
    var env = Object.assign({}, process.env, { WOC_LOGS_DIR: saved, WOC_LOGS_SOCK: sock, WOC_LOGS_COLLECT: collect, WOC_LOGS_PORT: '0',
        WOC_LOGS_IFACE: 'none0', WOC_LOGS_DF: path.join(d, 'df.sh'), BCS_REPORT_URL: 'http://127.0.0.1:' + relay.address().port + '/v1/report' });
    fs.writeFileSync(path.join(d, 'df.sh'), '#!/bin/sh\necho "Filesystem 1K-blocks Used Available Use% Mounted"\necho "x 9999999 1 9999999 1% /"\n');
    fs.chmodSync(path.join(d, 'df.sh'), 0o755);
    var svc = cp.spawn(process.execPath, [path.join(__dirname, '..', 'logs.js')], { env: env, stdio: ['ignore', 'pipe', 'pipe'] });
    var out = '';
    svc.stdout.on('data', function (x) { out += x; });
    svc.stderr.on('data', function (x) { out += x; });
    var end = setTimeout(function () { svc.kill(); console.error(out); assert.fail('no code back'); }, 20000);
    (function connect() {
        var c = net.connect(sock);
        c.on('error', function () { setTimeout(connect, 100); });
        c.on('connect', function () {
            c.write(JSON.stringify({ cmd: 'send', extra: 'app: BCS NAV 1.0.1\nCluster map: Error - cluster renderer not reachable' }) + '\n');
            var buf = '';
            c.on('data', function (x) {
                buf += x;
                buf.split('\n').forEach(function (l) {
                    var m = null;
                    try { m = JSON.parse(l); } catch (e) { return; }
                    if (m.sent !== 'NAV42') return;
                    clearTimeout(end);
                    assert.strictEqual(got.app, 'bcs_nav');
                    assert.ok(/cluster renderer not reachable/.test(got.log), 'the status file in it');
                    assert.ok(/THE LAST LINE/.test(got.log) && got.log.length < 210 * 1024, 'the newest lines of the big log, under the relay\'s limit');
                    assert.ok(/app: BCS NAV 1\.0\.1/.test(got.log), 'the app\'s state on top');
                    assert.ok(!/core\.bin ==/.test(got.log), 'a binary file listed only');
                    console.log('ok   send logs: saved, cut to text, posted, the code back to the app');
                    c.destroy(); svc.kill(); relay.close();
                });
            });
        });
    })();
});
