'use strict';
// node22 thumb.js <id> [--lease <path>]: i.ytimg.com's mqdefault.jpg as 320x180 RGBA (230400 bytes) on stdout.
// node22 thumb.js --avatar <url> [--lease <path>]: a commenter's picture (YouTube's image hosts only) as 64x64 RGBA.
// node22 thumb.js --big <id> [--lease <path>]: BCS - the loading screen's picture, 480x270 RGBA (518400 bytes): hqdefault.jpg
//   (480x360, its 16:9 middle 1:1), else mqdefault.jpg. Not hq720.jpg: its 1280x720 took the car's CPU from the start.
// node22 thumb.js --many <id>... : BCS - several 320x180 thumbs over kept connections, a record each as it comes: the id
//   (11 bytes), the length (u32 BE; 0: no picture, why on stderr), the RGBA.
// Runs as the fetch uid (env: only the Store's proxy, RT_PROXY; cwd /); the car has no image library, so the JPEG is decoded here.
const https = require('https');
const proxy = require('./proxy.js');
const decode = require('./vendor/jpeg-js/decoder.js');

const W = 320, H = 180, MAX = 2 * 1024 * 1024, TIMEOUT_MS = 8000, AV = 64, BW = 480, BH = 270;
// as ytd.js's AVATAR_RE: https, yt3/yt4.ggpht.com or .googleusercontent.com, a plain path
const AVATAR_RE = /^https:\/\/(yt[34]\.(?:ggpht|googleusercontent)\.com)(\/[\w\-/.=~]{1,300})$/;

// as ytd.js's uplinkLookup (Node 8 there); Node 22's autoSelectFamily asks with {all: true}
function uplinkLookup(leaseFile) {
    let servers = [];
    try { servers = (JSON.parse(require('fs').readFileSync(leaseFile || '/run/mgu-uplink/lease.json', 'utf8')).dns || []).filter((x) => typeof x === 'string'); } catch (e) { /* no lease: system resolver */ }
    if (!servers.length) return undefined;
    const r = new (require('dns').Resolver)();
    r.setServers(servers);
    return function (host, opts, cb) {
        if (typeof opts === 'function') { cb = opts; opts = {}; }
        r.resolve4(host, (e, a) => (e ? cb(e) : opts.all ? cb(null, a.map((address) => ({ address, family: 4 }))) : cb(null, a[0], 4)));
    };
}

// via (proxy.js fromEnv's): the TLS through its tunnel, the name looked up there
function fetchJpeg(host, where, lookup, via, agent) {
    return new Promise((resolve, reject) => {
        if (!via) return ask(null);
        return proxy.connect(via, host, 443, { timeoutMs: TIMEOUT_MS, lookup }, (e, sock) => (e ? reject(e)
            : ask(() => require('tls').connect({ socket: sock, servername: host }))));
        function ask(cc) {
            const o = { host, path: where, lookup, headers: { 'user-agent': 'Mozilla/5.0' } };
            if (agent && !cc) o.agent = agent;
            if (cc) Object.assign(o, { port: 443, defaultPort: 443, createConnection: cc });
            const req = https.request(o, (res) => {
                // 404 is YouTube's placeholder for private/removed videos; redirects are not followed
                if (res.statusCode !== 200) { res.resume(); return reject(new Error('http ' + res.statusCode)); }
                const parts = [];
                let n = 0;
                res.on('data', (d) => { n += d.length; if (n > MAX) req.destroy(new Error('body over 2 MB')); else parts.push(d); });
                res.on('end', () => resolve(Buffer.concat(parts)));
                res.on('error', reject);
            });
            req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('timeout')));
            setTimeout(() => req.destroy(new Error('timeout')), TIMEOUT_MS).unref();
            req.on('error', reject);
            req.end();
        }
    });
}

function thumbRgba(jpeg, w, h) {
    w = w || W; h = h || H;
    const img = decode(jpeg, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
    const out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const sy = Math.floor((y + 0.5) * img.height / h);
        for (let x = 0; x < w; x++) {
            const s = (sy * img.width + Math.floor((x + 0.5) * img.width / w)) * 4;
            const d = (y * w + x) * 4;
            out[d] = img.data[s]; out[d + 1] = img.data[s + 1]; out[d + 2] = img.data[s + 2]; out[d + 3] = 255;
        }
    }
    return out;
}

// BCS: the JPEG's 16:9 part (sddefault's 4:3 has black bars above and below) averaged into w x h: each output pixel the
// mean of the source pixels it covers - a 1280 or 640 wide source stays sharp, where nearest sampling shimmers
function bigRgba(jpeg, w, h) {
    const img = decode(jpeg, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
    const sw = img.width, ch = Math.min(img.height, Math.round(sw * 9 / 16)), y0 = Math.floor((img.height - ch) / 2);
    const out = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
        const ya = y0 + Math.floor(y * ch / h), yb = Math.max(ya + 1, y0 + Math.floor((y + 1) * ch / h));
        for (let x = 0; x < w; x++) {
            const xa = Math.floor(x * sw / w), xb = Math.max(xa + 1, Math.floor((x + 1) * sw / w));
            let r = 0, g = 0, b = 0, n = 0;
            for (let sy = ya; sy < yb; sy++) {
                for (let sx = xa; sx < xb; sx++) { const s = (sy * sw + sx) * 4; r += img.data[s]; g += img.data[s + 1]; b += img.data[s + 2]; n++; }
            }
            const d = (y * w + x) * 4;
            out[d] = Math.round(r / n); out[d + 1] = Math.round(g / n); out[d + 2] = Math.round(b / n); out[d + 3] = 255;
        }
    }
    return out;
}

// an avatar URL -> [host, path at 64 px] (its size suffix, "=s88-c-k-...", replaced), or null when not YouTube's
function avatarWhere(u) {
    const m = AVATAR_RE.exec(String(u || ''));
    return m ? [m[1], m[2].replace(/=[swh]\d+[^/]*$/, '') + '=s' + AV + '-c-k-c0x00ffffff-no-rj'] : null;
}

module.exports = { thumbRgba, bigRgba, uplinkLookup, avatarWhere };

function many(ids) {
    const lookup = uplinkLookup(), via = proxy.fromEnv(), agent = new https.Agent({ keepAlive: true, maxSockets: 4 });
    const say = (id, b) => {
        const h = Buffer.alloc(15);
        h.write(id, 0, 'latin1');
        h.writeUInt32BE(b ? b.length : 0, 11);
        process.stdout.write(b ? Buffer.concat([h, b]) : h);
    };
    ids = ids.filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
    return Promise.all(ids.map((id) => fetchJpeg('i.ytimg.com', '/vi/' + id + '/mqdefault.jpg', lookup, via, agent)
        .then((jpeg) => say(id, thumbRgba(jpeg)))
        .catch((e) => { process.stderr.write('thumb ' + id + ': ' + e.message + '\n'); say(id, null); })))
        .then(() => process.stdout.write('', () => process.exit(0)));
}

if (require.main === module) main();
function main() {
    const fail = (m) => { process.stderr.write('thumb: ' + m + '\n'); process.exit(1); };
    const a = process.argv.slice(2);
    try { require('os').setPriority(10); } catch (e) { /* as it is */ }   // BCS: a picture never holds up the video's start
    if (a[0] === '--many') return many(a.slice(1));
    const av = a[0] === '--avatar', big = a[0] === '--big', id = av ? null : big ? a[1] : a[0];
    const where = av ? avatarWhere(a[1]) : ['i.ytimg.com', '/vi/' + id + '/mqdefault.jpg'];
    const li = a.indexOf('--lease');
    if (av ? !where : !/^[A-Za-z0-9_-]{11}$/.test(id || '')) fail(av ? 'bad avatar' : 'bad id');
    if (li > 0 && !a[li + 1]) fail('--lease needs a path');
    const lookup = uplinkLookup(li > 0 ? a[li + 1] : undefined), via = proxy.fromEnv();
    const done = (b) => process.stdout.write(b, () => process.exit(0));
    if (big) {   // the first of the two that YouTube has (a 404 is "not made for this video")
        const tries = ['hqdefault.jpg', 'mqdefault.jpg'];
        const next = (k) => fetchJpeg('i.ytimg.com', '/vi/' + id + '/' + tries[k], lookup, via)
            .then((jpeg) => done(bigRgba(jpeg, BW, BH)))
            .catch((e) => (k + 1 < tries.length && /http 404/.test(e.message) ? next(k + 1) : fail(e.message)));
        next(0);
    } else {
        fetchJpeg(where[0], where[1], lookup, via)
            .then((jpeg) => done(av ? thumbRgba(jpeg, AV, AV) : thumbRgba(jpeg)))
            .catch((e) => fail(e.message));
    }
}
