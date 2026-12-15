// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS NAV: "Send logs to BCS". The newest saved archive (collect-logs.sh, already scrubbed of VINs, addresses,
 * names, keys and tokens) is cut down to text - every small file whole, the big logs' newest lines - and posted to
 * BCS's log relay (worker/bcs-logs in bcs-asia/bcs-apps), which files it in the private repo bcs-asia/bcs-logs and
 * answers a code the car shows.
 *
 *   build(archivePath, extra) -> text (at most MAX bytes)
 *   send(text, version, done(err, code))
 */
var fs = require('fs');
var zlib = require('zlib');
var https = require('https');

var REPORT_URL = process.env.BCS_REPORT_URL || 'https://bcs-logs.bcs-asia.workers.dev/v1/report';
var MAX = 200 * 1024;
// the newest part of each big file it keeps (bytes); anything else at most OTHER
var CAPS = [
    [/status\.json$/, 16384], [/probe\.txt$/, 16384], [/incidents\.txt$/, 16384],
    [/bcs-nav-map\.log$/, 60000], [/bcs-nav-render[^/]*\.log$/, 30000], [/patchd-logs\.json$/, 24000],
    [/journal[^/]*$/, 24000], [/kombi-net\.txt$/, 8000], [/samples\.log$/, 6000],
];
var OTHER = 4096;

/* the files of a tar (ustar), as [{name, data}] */
function untar(buf) {
    var out = [], off = 0;
    while (off + 512 <= buf.length) {
        var h = buf.slice(off, off + 512);
        if (h[0] === 0) break;
        var name = h.toString('utf8', 0, 100).replace(/\0.*$/, '');
        var prefix = h.toString('utf8', 345, 500).replace(/\0.*$/, '');
        if (prefix) name = prefix + '/' + name;
        var size = parseInt(h.toString('ascii', 124, 136).replace(/\0.*$/, '').trim() || '0', 8) || 0;
        var type = String.fromCharCode(h[156] || 48);
        off += 512;
        if (type === '0' || type === '\0') out.push({ name: name, data: buf.slice(off, off + size) });
        off += Math.ceil(size / 512) * 512;
    }
    return out;
}

function capOf(name) {
    for (var i = 0; i < CAPS.length; i++) if (CAPS[i][0].test(name)) return CAPS[i][1];
    return OTHER;
}

function textOf(b) {
    var s = b.toString('utf8');
    return /[\0]/.test(s.slice(0, 2000)) ? null : s;   // a binary file: left out
}

function build(archive, extra) {
    var files = untar(zlib.gunzipSync(fs.readFileSync(archive)));
    var parts = ['== BCS NAV report: ' + archive.split('/').pop() + ' ==', ''];
    if (extra) parts.push('== app ==', String(extra).slice(0, 8192), '');
    parts.push('== files ==');
    files.forEach(function (f) { parts.push(f.name + '  ' + f.data.length + ' B'); });
    parts.push('');
    var total = Buffer.byteLength(parts.join('\n'));
    // the files with a cap first (in its order), then the rest, smallest first
    var ranked = files.slice().sort(function (a, b) {
        var ia = CAPS.findIndex(function (c) { return c[0].test(a.name); }), ib = CAPS.findIndex(function (c) { return c[0].test(b.name); });
        if (ia < 0) ia = 99;
        if (ib < 0) ib = 99;
        return ia - ib || a.data.length - b.data.length;
    });
    ranked.forEach(function (f) {
        var s = textOf(f.data);
        if (s === null || total >= MAX) return;
        var cap = Math.min(capOf(f.name), MAX - total - 200);
        if (cap <= 0) return;
        var cut = s.length > cap ? '[... ' + (s.length - cap) + ' B before ...]\n' + s.slice(s.length - cap) : s;
        var block = '== ' + f.name + ' ==\n' + cut + '\n';
        total += Buffer.byteLength(block);
        parts.push(block);
    });
    var text = parts.join('\n');
    return Buffer.byteLength(text) > MAX ? text.slice(0, MAX - 1024) : text;
}

function osRelease() {
    try { return fs.readFileSync('/etc/os-release', 'utf8').slice(0, 2048); } catch (e) { return ''; }
}

function send(text, version, done) {
    var body = JSON.stringify({ app: 'bcs_nav', service: String(version || '0').replace(/[^\d.]/g, '').slice(0, 12) || '0', os: osRelease(), log: text });
    var u = new (require('url').URL)(REPORT_URL);
    var lib = u.protocol === 'http:' ? require('http') : https;   // (http: the tests' relay)
    var req = lib.request({ method: 'POST', hostname: u.hostname, path: u.pathname, port: u.port || (u.protocol === 'http:' ? 80 : 443), timeout: 30000,
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, function (res) {
        var b = '';
        res.setEncoding('utf8');
        res.on('data', function (d) { if (b.length < 4096) b += d; });
        res.on('end', function () {
            var j = null;
            try { j = JSON.parse(b); } catch (e) { /* not json */ }
            if (res.statusCode === 200 && j && j.id) return done(null, String(j.id));
            done(new Error(res.statusCode === 429 ? 'busy' : res.statusCode === 410 ? 'closed' : 'http ' + res.statusCode));
        });
    });
    req.on('timeout', function () { req.destroy(new Error('timeout')); });
    req.on('error', function (e) { done(e); });
    req.end(body);
}

module.exports = { build: build, send: send, untar: untar, MAX: MAX };
