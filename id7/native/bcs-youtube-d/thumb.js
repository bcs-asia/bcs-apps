'use strict';
// node22 thumb.js <id> [--lease <path>]: i.ytimg.com's mqdefault.jpg as 320x180 RGBA (230400 bytes) on stdout.
// node22 thumb.js --avatar <url> [--lease <path>]: a commenter's picture (YouTube's image hosts only) as 64x64 RGBA.
// node22 thumb.js --big <id> [--lease <path>]: BCS - the loading screen's picture, 640x360 RGBA (921600 bytes): hq720.jpg
//   (1280x720), else sddefault.jpg (640x480, its 16:9 middle), else mqdefault.jpg; averaged down (not nearest: sharp).
// node22 thumb.js --serve [--lease <path>]: BCS 0.5.22 - stays: a job a line on stdin ([n, args as above]), its picture on
//   stdout as a line {"n","len"} and len bytes, or {"n","err"}. A page's pictures then share one Node and one connection.
// Runs as the fetch uid (env: only the Store's proxy, RT_PROXY; cwd /); the car has no image library, so the JPEG is decoded here.
const https = require('https');
const proxy = require('./proxy.js');
const decode = require('./vendor/jpeg-js/decoder.js');

const W = 320, H = 180, MAX = 2 * 1024 * 1024, TIMEOUT_MS = 8000, AV = 64, BW = 640, BH = 360;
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

// args as the command line's -> its RGBA
function picture(a, lookup, via, agent) {
    const av = a[0] === '--avatar', big = a[0] === '--big', id = av ? null : big ? a[1] : a[0];
    const where = av ? avatarWhere(a[1]) : ['i.ytimg.com', '/vi/' + id + '/mqdefault.jpg'];
    if (av ? !where : !/^[A-Za-z0-9_-]{11}$/.test(id || '')) return Promise.reject(new Error(av ? 'bad avatar' : 'bad id'));
    if (!big) return fetchJpeg(where[0], where[1], lookup, via, agent).then((jpeg) => (av ? thumbRgba(jpeg, AV, AV) : thumbRgba(jpeg)));
    // the first of the three that YouTube has (a 404 is "not made for this video")
    const tries = ['hq720.jpg', 'sddefault.jpg', 'mqdefault.jpg'];
    const next = (k) => fetchJpeg('i.ytimg.com', '/vi/' + id + '/' + tries[k], lookup, via, agent)
        .then((jpeg) => bigRgba(jpeg, BW, BH), (e) => { if (k + 1 < tries.length && /http 404/.test(e.message)) return next(k + 1); throw e; });
    return next(0);
}

if (require.main === module) {
    const fail = (m) => { process.stderr.write('thumb: ' + m + '\n'); process.exit(1); };
    const a = process.argv.slice(2), li = a.indexOf('--lease'), via = proxy.fromEnv();
    if (li >= 0 && !a[li + 1]) fail('--lease needs a path');
    const lease = li >= 0 ? a[li + 1] : undefined;
    if (a[0] === '--serve') {
        const agent = new https.Agent({ keepAlive: true, maxSockets: 6, maxFreeSockets: 2 });
        process.stdout.on('error', () => process.exit(0));
        require('readline').createInterface({ input: process.stdin }).on('line', (l) => {
            let n, args;
            try { [n, args] = JSON.parse(l); } catch (e) { return; }
            // (the lease read for each: the car may have another uplink meanwhile)
            Promise.resolve().then(() => picture(args, uplinkLookup(lease), via, agent)).then((b) => {
                process.stdout.write(JSON.stringify({ n, len: b.length }) + '\n');
                process.stdout.write(b);
            }, (e) => process.stdout.write(JSON.stringify({ n, err: String(e && e.message || e).slice(0, 200) }) + '\n'));
        }).on('close', () => process.exit(0));
    } else {
        picture(a, uplinkLookup(lease), via).then((b) => process.stdout.write(b, () => process.exit(0)), (e) => fail(e.message));
    }
}
