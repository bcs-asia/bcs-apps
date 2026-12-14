'use strict';
// node22 thumb.js <id> [--lease <path>]: i.ytimg.com's mqdefault.jpg as 320x180 RGBA (230400 bytes) on stdout.
// node22 thumb.js --big <id> [--lease <path>]: BCS - the loading screen's picture, 640x360 RGBA (921600 bytes): hq720.jpg
//   (1280x720), else sddefault.jpg (640x480, its 16:9 middle), else mqdefault.jpg; averaged down (not nearest: sharp).
// Runs as the fetch uid (env {}, cwd /); the car has no image library, so the JPEG is decoded here.
const https = require('https');
const decode = require('./vendor/jpeg-js/decoder.js');

const W = 320, H = 180, MAX = 2 * 1024 * 1024, TIMEOUT_MS = 8000, BW = 640, BH = 360;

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

function fetchJpeg(id, lookup, file) {
    return new Promise((resolve, reject) => {
        const req = https.request({ host: 'i.ytimg.com', path: '/vi/' + id + '/' + (file || 'mqdefault.jpg'), lookup, headers: { 'user-agent': 'Mozilla/5.0' } }, (res) => {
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
    });
}

function thumbRgba(jpeg) {
    const img = decode(jpeg, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 4, maxMemoryUsageInMB: 64 });
    const out = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
        const sy = Math.floor((y + 0.5) * img.height / H);
        for (let x = 0; x < W; x++) {
            const s = (sy * img.width + Math.floor((x + 0.5) * img.width / W)) * 4;
            const d = (y * W + x) * 4;
            out[d] = img.data[s]; out[d + 1] = img.data[s + 1]; out[d + 2] = img.data[s + 2]; out[d + 3] = 255;
        }
    }
    return out;
}

// BCS: the 16:9 middle of the JPEG box-averaged down to w x h (sharp at the loading screen's size, unlike nearest)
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

module.exports = { thumbRgba, bigRgba, uplinkLookup };

if (require.main === module) {
    const fail = (m) => { process.stderr.write('thumb: ' + m + '\n'); process.exit(1); };
    const a = process.argv.slice(2);
    const big = a[0] === '--big', id = big ? a[1] : a[0];
    const li = a.indexOf('--lease');
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) fail('bad id');
    if (li > 0 && !a[li + 1]) fail('--lease needs a path');
    const lookup = uplinkLookup(li > 0 ? a[li + 1] : undefined), done = (b) => process.stdout.write(b, () => process.exit(0));
    if (big) {   // the first of the three that YouTube has (a 404 is "not made for this video")
        const tries = ['hq720.jpg', 'sddefault.jpg', 'mqdefault.jpg'];
        const next = (k) => fetchJpeg(id, lookup, tries[k]).then((jpeg) => done(bigRgba(jpeg, BW, BH)))
            .catch((e) => (k + 1 < tries.length && /http 404/.test(e.message) ? next(k + 1) : fail(e.message)));
        next(0);
    } else {
        fetchJpeg(id, lookup).then((jpeg) => done(thumbRgba(jpeg))).catch((e) => fail(e.message));
    }
}
