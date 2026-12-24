'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
// Log reports (BCS, service 0.6.0): what leaves the car when the user presses Send logs in the app, and only then.
// redactLog is the iDrive 7 service's own (bcs-youtube-d/ytd.js). Node 8.
const fs = require('fs');
const crypto = require('crypto');
const ID_RE = /^[A-Za-z0-9_-]{11}$/;

// text -> the same text with nothing that names the account, the car, the user or what was watched. k: what the daemon
// knows {secrets, titles, ids: {id: 'v'|'p'|'c'}}; salt: one report's, so a video keeps one tag (v#1a2b) in it, and
// reports can't be matched to each other. Node 8: no lookbehind, no named groups, no replaceAll.
function redactLog(text, k, salt, cacheDir) {
    const tag = (kind, id) => kind + '#' + crypto.createHash('sha256').update(salt + id).digest('hex').slice(0, 4);
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const longest = (a, min) => a.filter((x, i) => typeof x === 'string' && x.length >= min && a.indexOf(x) === i).sort((x, y) => y.length - x.length);
    let s = String(text);
    // what the daemon knows, word for word (min lengths: a short value would shred ordinary words)
    longest(k.secrets || [], 6).forEach((x) => { s = s.split(x).join('[secret]'); });
    longest(k.titles || [], 6).forEach((x) => { s = s.split(x).join('[title]'); });
    const ids = k.ids || {};
    longest(Object.keys(ids), 10).forEach((x) => { s = s.split(x).join(tag(ids[x], x)); });
    // the Store's proxy by context, at any length and whichever it was: "through socks5 <host:port>", "proxy <host:port>:"
    s = s.replace(/AIza[0-9A-Za-z_-]{30,}/g, '[secret]');   // a Gemini key, whichever (the daemon's own is in secrets too)
    s = s.replace(/(\bnetwork: through \w+ |\bproxy )(\[[0-9a-f:.]+\]|[^\s:\[\]]+):\d{1,5}\b/gi, '$1[proxy]');
    // tokens, cookies, e-mails
    s = s.replace(/\b(Bearer|OAuth)\s+[\w.~+\/-]+=*/gi, '$1 [secret]')
        .replace(/\bya29\.[\w.-]+/g, '[secret]').replace(/\b1\/\/[\w.-]{20,}/g, '[secret]')
        .replace(/\b((?:access_token|refresh_token|device_code|user_code|client_secret|id_token)["']?\s*[:=]\s*["']?)[^"'&\s,;}]+/gi, '$1[secret]')
        .replace(/\b(Set-Cookie|Cookie)\b\s*[:=].*/gi, '$1: [secret]')
        .replace(/\b(SAPISID|APISID|HSID|SSID|SID|LOGIN_INFO|VISITOR_INFO1_LIVE|YSC|__Secure-[\w-]+)=[^;\s"']+/g, '$1=[secret]')
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]');
    // a URL: its scheme and host only (googlevideo URLs carry ip= and signatures; paths carry ids)
    s = s.replace(/\b([a-z][a-z0-9+.-]*:\/\/)(?:[^\/\s"'<>@]*@)?([^\/\s"'<>?#]+)[^\s"'<>]*/gi, '$1$2')
        // a path with a query and no scheme (urllib3's "with url: /videoplayback?...&ip=..."), a lone ip= value
        .replace(/\/[^\s"'()<>?]*\?[^\s"'()<>]+/g, '/[path]').replace(/\bip=[^&\s"'()]+/gi, 'ip=[ip]');
    // ids by their context: a cache path, the log lines that name one, yt-dlp's "[youtube] <id>:", JSON keys
    if (cacheDir) {
        s = s.replace(new RegExp(esc(cacheDir) + '([^\\s"\']*)', 'g'),
            (x, rest) => cacheDir + rest.replace(/\/([\w-]{11})(?=[\/.]|$)/g, (y, id) => '/' + tag('v', id)));
    }
    s = s.replace(/((?:\bv=|\bwatch\/|\/vi\/|youtu\.be\/|\/shorts\/|\/embed\/|\[youtube\]\s+|\b(?:fetch|thumb|prefetch|play|lru:)\s+|"(?:id|videoId|video_id)"\s*:\s*"))([\w-]{11})(?![\w-])/g,
        (x, pre, id) => pre + tag('v', id))
        .replace(/(lru removed )([\w#,-]+)/g, (x, pre, l) => pre + l.split(',').map((id) => (ID_RE.test(id) ? tag('v', id) : id)).join(','))
        .replace(/((?:\blist=|"playlistId"\s*:\s*"))([\w-]{2,64})/g, (x, pre, id) => pre + tag('p', id))
        .replace(/\bUC[\w-]{22}(?![\w-])/g, (id) => tag('c', id));
    // the car's VIN (17 characters, a letter among them), public IP addresses (v4: not 127/8, 10/8, 172.16/12, 192.168/16)
    s = s.replace(/\b[A-HJ-NPR-Z0-9]{17}\b/g, (x) => (/[A-Z]/.test(x) ? '[vin]' : x))
        .replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, (x, a, b) => {
            a = Number(a); b = Number(b);
            const own = a === 127 || a === 10 || a === 0 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
            return own || x.split('.').some((n) => Number(n) > 255) ? x : '[ip]';
        })
        .replace(/\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}\b/gi, (x) => (/^(fe80|fc|fd)/i.test(x) ? x : '[ip]'));
    return s;
}
// the newest lines that fit in max bytes (a line on its own past max: none)
function lastBytes(ls, max) {
    let size = 0, i = ls.length;
    while (i > 0 && size + Buffer.byteLength(ls[i - 1]) + 1 <= max) size += Buffer.byteLength(ls[--i]) + 1;
    return ls.slice(i);
}
// a file's last n lines (from its last 256 KiB); [] when it can't be read
function tailLines(f, n) {
    try {
        const fd = fs.openSync(f, 'r');
        try {
            const size = fs.fstatSync(fd).size, len = Math.min(size, 256 << 10), b = Buffer.alloc(len);
            fs.readSync(fd, b, 0, len, size - len);
            const ls = b.toString('utf8').split('\n');
            if (len < size) ls.shift();   // cut mid-line
            return ls.filter(Boolean).slice(-n);
        } finally { fs.closeSync(fd); }
    } catch (e) { return []; }
}

// ---- the car's previous / next buttons: which signals its interface catalog names for them, for a later version to
// listen to. Names only, read from a file: nothing is asked of the car or sent to it.
const KEY_IFACE = /controlelements|CenterStack|ControllerElements|PushButton|HardKey|KeyPanel|ControlPanel|OperatingUnit|OperatingFacility|OperatingPanel|SteeringWheel/i;
const KEY_WORDS = /SUCHLAUF|SEARCH_?SWITCH|SKIP|AUTOMATIC_?TUNING|TITEL_?SPRUNG|TRACK_?(NEXT|PREV)|(NEXT|PREV(IOUS)?)_?TRACK/i;
const KEYS_MAX = 60;
function keyLines(db) {
    const ifs = db && db.interfaces;
    if (!ifs || typeof ifs !== 'object') return ['not readable as a catalog'];
    const own = [], other = [];
    Object.keys(ifs).forEach((n) => {
        const it = ifs[n] || {}, near = KEY_IFACE.test(n);
        ['fields', 'attributes', 'events', 'broadcasts'].forEach((kind) => {
            const ms = it[kind];
            if (!ms || typeof ms !== 'object') return;
            Object.keys(ms).forEach((m) => {
                const text = JSON.stringify(ms[m]) || '';
                if (!KEY_WORDS.test(m) && !KEY_WORDS.test(text)) return;
                const said = (text.match(/"[A-Z][A-Z0-9_]{3,60}"/g) || []).map((x) => x.slice(1, -1)).filter((x) => KEY_WORDS.test(x));
                (near ? own : other).push(n + '.' + m + ' (' + kind + ')' + (said.length ? ': ' + said.slice(0, 6).join(' ') : ''));
            });
        });
    });
    const some = own.concat(other), out = some.slice(0, KEYS_MAX);
    if (some.length > out.length) out.push('(+' + (some.length - out.length) + ' more)');
    return out.length ? out : ['no skip button in its ' + Object.keys(ifs).length + ' interfaces'];
}
// ytd.js --keys <catalog>...: the lines as JSON on stdout (a process of its own: the catalog is some MB of JSON)
function keysMain(files) {
    let out = [];
    files.forEach((f) => {
        out.push(f + (fs.existsSync(f) ? ':' : ': not there'));
        if (!fs.existsSync(f)) return;
        try {
            if (fs.statSync(f).size > 64 << 20) { out.push('too big'); return; }
            out = out.concat(keyLines(JSON.parse(fs.readFileSync(f, 'utf8'))));
        } catch (e) { out.push('not read: ' + String(e && e.message || e).slice(0, 160)); }
    });
    return out;
}

module.exports = { redactLog: redactLog, lastBytes: lastBytes, tailLines: tailLines, keyLines: keyLines, keysMain: keysMain };
