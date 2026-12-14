'use strict';
/**
 * mock-tube.js - BCS MGU Simulator: a stand-in for the BCS TUBE service (bcs-youtube-d / bcs-youtube-d8) so the app
 * has something to show on a PC. Speaks the control socket's JSON lines (apps/bcs_youtube/yt.js has the protocol):
 * signed in, Home / Subscriptions / Watch later / History feeds with shelves, search, channels, playlists, generated
 * thumbnails, and a player that counts time (no real video or sound: the simulator draws a stand-in in the video's
 * rect). Nothing goes to YouTube.
 *
 *   const tube = startMockTube(socketPath, log);   // tube.close()
 */
const net = require('net');
const fs = require('fs');

const WORDS = ['M4 CSL', 'Sepang lap', 'iDrive 8 tips', 'Coding guide', 'B58 sound', 'Night drive KL', 'Genting run', 'M2 review',
    'Retrofit vlog', 'HUD install', 'CarPlay full screen', 'X5 road trip', 'Track day', 'Detailing', 'S58 tune', 'Launch control'];
const CHANNELS = ['BCS Automotive', 'Demo Channel', 'Track Notes', 'Garage Diaries', 'Drive Malaysia', 'Singapore Cars'];

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function video(seed, i) {
    const h = hash(seed + ':' + i);
    return {
        id: ('sim' + h.toString(36) + i.toString(36) + 'xxxxxxxxxxx').slice(0, 11),
        title: WORDS[h % WORDS.length] + ' - demo video ' + (i + 1),
        channel: CHANNELS[(h >>> 8) % CHANNELS.length],
        duration_s: 60 + (h % 1500),
        meta: [((h >>> 4) % 900 + 1) + 'K views', ((h >>> 12) % 11 + 1) + ' days ago'],
    };
}
const chId = (k) => ('UCbcsSimulatorChannel' + k + 'xxxxxxxxx').slice(0, 24);
const list = (seed, n) => Array.from({ length: n }, (_, i) => video(seed, i));
const shelves = (seed) => [
    { title: 'Recommended', items: list(seed + 'a', 12) },
    { title: 'BMW coding', items: list(seed + 'b', 10) },
    { title: 'Track days', items: list(seed + 'c', 8) },
];

/** 160 x 90 (or 320 x 180) RGBA: a gradient in the id's colour, a band and a "play" mark */
function thumb(id, w, h) {
    const k = hash(id), hue = k % 360;
    const rgb = (hh, s, l) => {
        const a = s * Math.min(l, 1 - l), f = (n) => { const q = (n + hh / 30) % 12; return l - a * Math.max(-1, Math.min(q - 3, 9 - q, 1)); };
        return [f(0) * 255, f(8) * 255, f(4) * 255];
    };
    const c1 = rgb(hue, 0.55, 0.42), c2 = rgb((hue + 40) % 360, 0.6, 0.18);
    const d = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const t = (x / w + y / h) / 2, o = (y * w + x) * 4;
        let r = c1[0] * (1 - t) + c2[0] * t, g = c1[1] * (1 - t) + c2[1] * t, b = c1[2] * (1 - t) + c2[2] * t;
        if (y > h * 0.78) { r *= 0.45; g *= 0.45; b *= 0.45; }
        // a play triangle in the middle
        const cx = x - w / 2, cy = y - h * 0.42, s = h * 0.16;
        if (cx > -s * 0.6 && cx < s * 0.8 && Math.abs(cy) < (s * 0.8 - cx) * 0.6) { r = g = b = 240; }
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    return d.toString('base64');
}

function startMockTube(sock, log) {
    log = log || { info() {}, warn() {} };
    try { fs.unlinkSync(sock); } catch (e) {}
    const conns = new Set();
    const player = { state: 'idle', id: null, title: '', elapsed: 0, total: 0, timer: null };
    const all = (o) => conns.forEach((c) => c.write(JSON.stringify(o) + '\n'));
    const tickPlayer = () => {
        if (player.state !== 'playing') return;
        player.elapsed = Math.min(player.total, player.elapsed + 1);
        all({ ev: 'time', elapsed: player.elapsed * 1000, total: player.total * 1000 });
        if (player.elapsed >= player.total) { player.state = 'ended'; sendState(); }
    };
    const sendState = () => all({ ev: 'state', state: player.state, pct: player.state === 'preparing' ? 40 : 100, id: player.id, title: player.title });
    const server = net.createServer((c) => {
        conns.add(c);
        let buf = '';
        const out = (o) => c.write(JSON.stringify(o) + '\n');
        c.setEncoding('utf8');
        c.on('error', () => {});
        c.on('close', () => conns.delete(c));
        c.on('data', (x) => {
            buf += x;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1);
                let m; try { m = JSON.parse(line); } catch (e) { continue; }
                handle(m, out);
            }
        });
    });
    function handle(m, out) {
        const ev = (o) => out(o);
        switch (m.cmd) {
        case 'hello': ev({ ev: 'hello', service: 'bcs-sim-mock 1.0', caps: ['related'] }); break;
        case 'status': sendState(); break;
        case 'auth_status': ev({ ev: 'auth', state: 'signed_in' }); break;
        case 'auth': ev({ ev: 'auth', state: 'code', code: 'SIM-0000', url: 'yt.be/activate', expires: 600 }); setTimeout(() => ev({ ev: 'auth', state: 'signed_in' }), 4000); break;
        case 'sign_out': ev({ ev: 'auth', state: 'signed_out' }); break;
        case 'feed': ev({ ev: 'feed', which: m.which, items: list('feed' + m.which, 16), shelves: m.which === 'home' ? shelves('home') : [] }); break;
        case 'search': ev({ ev: 'results', q: m.q, items: list('q' + m.q, 20) }); break;
        case 'related': ev({ ev: 'related', id: m.id, items: list('rel' + m.id, 10) }); break;
        case 'thumb': { const big = m.big === true; const w = big ? 640 : 320, h = big ? 360 : 180; ev({ ev: 'thumb', id: m.id, w, h, big: big || undefined, rgba: thumb(String(m.id), w, h) }); break; }
        case 'channels': ev({ ev: 'channels', items: CHANNELS.map((t, k) => ({ id: chId(k), title: t, handle: '@' + t.replace(/\s/g, '').toLowerCase() })) }); break;
        case 'channel': ev({ ev: 'channel', id: m.id, items: list('ch' + m.id, 14), shelves: shelves('ch' + m.id) }); break;
        case 'playlists': ev({ ev: 'playlists', items: [{ id: 'pl1', title: 'Coding how-tos', count: 12, meta: '12 videos', thumb: video('pl1', 0).id }, { id: 'pl2', title: 'Track days', count: 8, meta: '8 videos', thumb: video('pl2', 0).id }] }); break;
        case 'playlist': ev({ ev: 'playlist', id: m.id, title: m.id === 'pl2' ? 'Track days' : 'Coding how-tos', items: list('pl' + m.id, 12) }); break;
        case 'library': ev({ ev: 'library', items: [] }); break;
        case 'health': ev({ ev: 'health', key: 'sim', ok: true, text: 'Simulator: mock service, no network used' }); ev({ ev: 'health', done: true }); break;
        case 'play': {
            const v = video(String(m.id), 0);
            Object.assign(player, { id: m.id, title: v.title, elapsed: 0, total: v.duration_s, state: 'preparing' });
            sendState();
            clearInterval(player.timer);
            setTimeout(() => { if (player.id === m.id && player.state === 'preparing') { player.state = 'playing'; sendState(); } }, 900);
            player.timer = setInterval(tickPlayer, 1000);
            break;
        }
        case 'pause': if (player.state === 'playing') { player.state = 'paused'; sendState(); } break;
        case 'resume': if (player.state === 'paused') { player.state = 'playing'; sendState(); } break;
        case 'seek': player.elapsed = Math.max(0, Math.min(player.total, Math.round((m.ms || 0) / 1000))); all({ ev: 'time', elapsed: player.elapsed * 1000, total: player.total * 1000 }); break;
        case 'stop': clearInterval(player.timer); Object.assign(player, { state: 'idle', id: null, elapsed: 0 }); sendState(); break;
        case 'send_logs': ev({ ev: 'logs_sent', id: 'SIM-LOGS' }); break;
        case 'quality': case 'fill': case 'video': case 'auto_download': case 'remove': case 'download': case 'gemini_key': break;
        default: ev({ ev: 'error', msg: 'unknown cmd ' + m.cmd });
        }
    }
    server.listen(sock, () => log.info('mock BCS TUBE service on ' + sock));
    server.on('error', (e) => log.warn('mock BCS TUBE service: ' + e.message));
    return { close() { clearInterval(player.timer); conns.forEach((c) => c.destroy()); server.close(); try { fs.unlinkSync(sock); } catch (e) {} } };
}

module.exports = { startMockTube };
