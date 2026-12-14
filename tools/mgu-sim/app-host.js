'use strict';
/**
 * app-host.js - BCS MGU Simulator: one app's process. Runs a built kit app (a stage: <dir>/source/javascript/app.js
 * and its kit/) as on the car, through the repo's head-unit stub (id7|id8/kit/tools/hu-stub.js runLive): the real
 * RHMI stand-in, settings, signals fed from the simulator and the controller. In place of the car's GPU renderer
 * (mgu-render) it serves a fake one on a private socket, speaking mgu-render/1: READY with the profile's screen,
 * touch routed, ticks, the app's placement, show/hide, claims and the controller grab. Each frame the app sends is
 * drawn in software (surface.js) and handed to the simulator as a PNG.
 *
 *   forked by sim.js:  node app-host.js <hu-stub.js> <stage> <dataDir>   env SIM_PROFILE = JSON (see sim.js PROFILES)
 *
 * IPC from sim.js: {t:'simtouch', phase, x, y} (screen px), {t:'simccu', ev:{knob,pb,df}}, {t:'simfeed', iface, field,
 * value} (a SOME/IP notification, raw values), and what runLive takes
 * ({t:'set'}, {t:'sig'}, {t:'hmi'}, {t:'click'}). To sim.js: runLive's messages, plus {t:'frame', png(base64), place,
 * screen, videos, ms}, {t:'renderer', ...state} and {t:'claims', rects}.
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');

const [stub, stage, dataDir] = process.argv.slice(2);
const profile = JSON.parse(process.env.SIM_PROFILE || '{}');
const screen = profile.screen || { w: 1920, h: 720 };
const area = profile.area || { x: 0, y: 0, w: screen.w, h: screen.h };
const FRAME_MS = Number(process.env.SIM_FRAME_MS || 90);       // the most often a frame is drawn and sent
const kitDir = path.join(path.resolve(stage), 'source', 'javascript', 'kit');
const { drawSurface } = require('./surface');

const send = (m) => { if (process.connected) process.send(m); };

// ---- the fake mgu-render (mgu-render/1)
const M = { HELLO: 1, PLACE: 2, SHOW: 3, FRAME: 7 };
const X = { MODE: 0x4d520001, GRAB: 0x4d520002, READY: 0x4d520101, STATE: 0x4d520102, CCU: 0x4d520103 };
const CLAIM = 9, TOUCH = 105, TICK = 102, READY = 101;
const u32 = (type, ws) => { const b = Buffer.alloc(8 + ws.length * 4); b.writeUInt32LE(type, 0); b.writeUInt32LE(ws.length * 4, 4); ws.forEach((w, i) => b.writeUInt32LE(w >>> 0, 8 + i * 4)); return b; };
const rs = { conn: null, native: false, place: null, visible: false, grab: false, claims: [], frames: 0, hello: '' };
let lastWords = null, lastKey = '', drawTimer = null, drawnAt = 0, tickN = 0;

function rendererState() {
    send({ t: 'renderer', connected: !!rs.conn, native: rs.native, place: rs.place, visible: rs.visible, grab: rs.grab, frames: rs.frames, hello: rs.hello });
}
function xstate() { if (rs.conn && rs.native) rs.conn.write(u32(X.STATE, [1, rs.visible ? 1 : 0, 1])); }

function onMessage(type, p) {
    if (type === M.HELLO) {
        rs.hello = p.toString('latin1').replace(/\0/g, ' ').trim();
        rs.native = /proto=mgu-render\/1/.test(rs.hello);
        // X_READY: version, modes (layer), caps (touch | controller | front gate), embed box, app area, largest pixmap, refresh (mHz)
        if (rs.native) rs.conn.write(u32(X.READY, [1, 1, 1 | 2 | 4, 0, 0, 0, 0, area.x, area.y, area.w, area.h, 4096, 60000]));
        rs.conn.write(u32(READY, [4, screen.w, screen.h, 1]));
        rendererState();
    } else if (type === M.PLACE && p.length >= 28) {
        rs.place = { x: p.readInt32LE(0), y: p.readInt32LE(4), w: p.readInt32LE(8), h: p.readInt32LE(12), scale: p.readFloatLE(16), ox: p.readFloatLE(20), oy: p.readFloatLE(24) };
        lastKey = '';
        rendererState();
        if (lastWords) schedule();
    } else if (type === M.SHOW && p.length >= 4) {
        rs.visible = !!p.readUInt32LE(0);
        xstate();
        rendererState();
        if (!rs.visible) send({ t: 'frame', hidden: true });
        else if (lastWords) { lastKey = ''; schedule(); }
    } else if (type === X.GRAB && p.length >= 4) {
        rs.grab = !!p.readUInt32LE(0);
    } else if (type === CLAIM && p.length >= 4) {
        const n = p.readUInt32LE(0), rects = [];
        for (let k = 0; k < n && 4 + k * 16 + 16 <= p.length; k++) rects.push(['x', 'y', 'w', 'h'].reduce((o, key, j) => { o[key] = p.readFloatLE(4 + k * 16 + j * 4); return o; }, {}));
        rs.claims = rects;
        send({ t: 'claims', rects });
    } else if (type === M.FRAME) {
        rs.frames++;
        // (a copy: the app reuses its buffers)
        lastWords = new Uint32Array(p.buffer.slice(p.byteOffset, p.byteOffset + p.length));
        schedule();
    }
}

function schedule() {
    if (drawTimer) return;
    drawTimer = setTimeout(draw, Math.max(0, drawnAt + FRAME_MS - Date.now()));
}
function draw() {
    drawTimer = null;
    if (!lastWords || !rs.place || !rs.visible) return;
    const buf = Buffer.from(lastWords.buffer, lastWords.byteOffset, lastWords.byteLength);
    // unchanged frames (the app resends the last one as a keepalive) are not drawn again
    const key = rs.place.w + 'x' + rs.place.h + ':' + require('crypto').createHash('sha1').update(buf).digest('base64');
    if (key === lastKey) return;
    lastKey = key;
    const t0 = Date.now();
    try {
        const r = drawSurface(lastWords, rs.place, kitDir);
        drawnAt = Date.now();
        send({ t: 'frame', png: r.png.toString('base64'), place: rs.place, screen, videos: r.videos, ms: drawnAt - t0 });
    } catch (e) {
        drawnAt = Date.now();
        send({ t: 'log', l: 'error', s: 'simulator: frame not drawn: ' + (e && e.stack || e) });
    }
}

const sockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-sim-render-'));
const sockPath = path.join(sockDir, 'render.sock');
const server = net.createServer((c) => {
    if (rs.conn) rs.conn.destroy();
    rs.conn = c; rs.native = false; rs.place = null; rs.visible = false; rs.claims = [];
    let buf = Buffer.alloc(0);
    c.on('error', () => {});
    c.on('close', () => { if (rs.conn === c) { rs.conn = null; rendererState(); } });
    c.on('data', (d) => {
        buf = buf.length ? Buffer.concat([buf, d]) : d;
        while (buf.length >= 8) {
            const type = buf.readUInt32LE(0), len = buf.readUInt32LE(4);
            if (buf.length < 8 + len) break;
            const p = buf.slice(8, 8 + len);
            buf = buf.slice(8 + len);
            try { onMessage(type, p); } catch (e) { send({ t: 'log', l: 'warn', s: 'simulator renderer: ' + e }); }
        }
    });
});
// the renderer's ticks: it can take the next frame (about 30 a second while the app is shown)
setInterval(() => {
    if (!rs.conn || !rs.visible) return;
    tickN++;
    rs.conn.write(u32(TICK, [tickN, Date.now() & 0xffffffff]));
}, 33);

// touch in screen px -> the logical px of the app's placement, as mgu-render sends it
function touch(phase, sx, sy) {
    const pl = rs.place;
    if (!rs.conn || !pl || !rs.visible) return false;
    if (sx < pl.x || sy < pl.y || sx >= pl.x + pl.w || sy >= pl.y + pl.h) return false;
    const x = (sx - pl.x - (pl.ox || 0)) / pl.scale, y = (sy - pl.y - (pl.oy || 0)) / pl.scale;
    const b = Buffer.alloc(8 + 12);
    b.writeUInt32LE(TOUCH, 0); b.writeUInt32LE(12, 4);
    b.writeUInt32LE(phase, 8); b.writeFloatLE(x, 12); b.writeFloatLE(y, 16);
    rs.conn.write(b);
    return true;
}

let ccuSeq = 0;
process.on('message', (m) => {
    if (m.t === 'simtouch') touch(Number(m.phase), Number(m.x), Number(m.y));
    else if (m.t === 'simccu') {
        // the controller: to the app through the renderer while it holds the grab, else as the HMI's FrontCCU
        ccuSeq = (ccuSeq + 1) & 0xff;
        const ev = { seq: ccuSeq, knob: m.ev.knob & 0xffff, pb: m.ev.pb | 0, df: m.ev.df | 0 };
        if (rs.grab && rs.conn && rs.native) {
            const b = Buffer.alloc(8 + 8);
            b.writeUInt32LE(X.CCU, 0); b.writeUInt32LE(8, 4);
            b[8] = ev.seq; b.writeUInt16BE(ev.knob, 9); b[11] = ev.pb; b[12] = ev.df;
            rs.conn.write(b);
        } else process.emit('message', { t: 'ccu', ev, grabbed: false });
    } else if (m.t === 'simfeed') { if (hu && hu.feed) hu.feed(m.iface, m.field, m.value); }
    else if (m.t === 'simredraw') { lastKey = ''; schedule(); }
});
let hu = null;

server.listen(sockPath, () => {
    process.env.MGU_RENDERD_SOCKET = sockPath;
    delete process.env.MGU_RENDERER;
    const { runLive } = require(path.resolve(stub));
    if (typeof runLive !== 'function') { send({ t: 'log', l: 'error', s: 'simulator: ' + stub + ' has no runLive export' }); process.exit(2); }
    hu = runLive(path.resolve(stage), path.resolve(dataDir));
});
process.on('exit', () => { try { fs.rmSync(sockDir, { recursive: true, force: true }); } catch (e) {} });
process.on('uncaughtException', (e) => send({ t: 'log', l: 'error', s: 'uncaught: ' + (e && e.stack || e) }));
