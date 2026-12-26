// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* A stand-in for bcs-nav-render's socket (its PROTOCOL.md): says yes to everything, answers as the cluster does
 * (loading, loaded, shown) and keeps every message with its time, for tests and for preview.html to draw. */
const net = require('net');
const fs = require('fs');

/* the renderer's own names, a mat4 each (PROTOCOL.md): as anything else the car's display does not compile the shader */
const reserved = (m) => (m.op === 'layer' && /uniform\s+(?!mat4)\w+\s+u_(mvp|mv|m|v|p|normal)\s*[;\[]/.test(m.fs || '') ? 'effect did not compile (a reserved uniform)' : '');
function start(sock, o) {
    o = Object.assign({ loadMs: 150, showMs: 120, hello: {} }, o);
    const f = { log: [], t0: Date.now(), conns: new Set(), layers: new Map(), panel: '', hud: '', hudLayers: new Map(), hudLog: [] };
    const now = () => Date.now() - f.t0;
    try { fs.unlinkSync(sock); } catch (e) { /* none */ }
    /* the HUD's client: its own log and target */
    const hud = (m, send) => {
        f.hudLog.push({ t: now(), m: m });
        if (m.op === 'hello') { send(Object.assign({ ev: 'hello', proto: 1, backend: 'id7', targets: o.hudTargets || 'map:1088x480,panel:1920x720,hud:800x480', preload: 1, canvas: 1, values: 1, text: 1, curves: 1 }, o.hello)); return; }
        if (m.op === 'layer') f.hudLayers.set(m.ref, Object.assign({ visible: 1 }, m)); else if (m.op === 'set') { const l = f.hudLayers.get(m.ref); if (l) Object.assign(l, m); } else return;
        const on = Array.from(f.hudLayers.values()).some((l) => l.visible), want = on ? 'shown' : f.hud ? 'loaded' : '';
        if (want !== f.hud) { f.hud = want; setTimeout(() => send({ ev: 'target', target: 'hud', state: want }), 40); }
    };
    f.server = net.createServer((c) => {
        f.conns.add(c);
        let buf = Buffer.alloc(0), isHud = false;
        const send = (x) => { const b = Buffer.from(JSON.stringify(x)), m = Buffer.alloc(5); m.writeUInt32LE(b.length + 1, 0); m[4] = 0x4a; if (!c.destroyed) c.write(Buffer.concat([m, b])); };
        f.send = send;
        const target = (state) => { if (f.panel === state) return; f.panel = state; send({ ev: 'target', target: 'panel', state: state }); };
        const decide = () => {
            const on = Array.from(f.layers.values()).filter((l) => l.visible && !l.canvas);
            if (on.length && f.panel !== 'shown' && !f.showing && !f.blocked) { f.showing = true; setTimeout(() => { f.showing = false; target('shown'); tell(); }, o.showMs); } else if (!on.length && f.panel === 'shown') target('loaded');
            else if (!on.length && !f.panel && Array.from(f.layers.values()).some((l) => l.preload)) setTimeout(() => { if (!f.panel) target('loaded'); }, o.loadMs);
            if (f.panel === 'shown') tell();
        };
        const tell = () => f.layers.forEach((l, ref) => { const s = l.visible ? 'shown' : 'hidden'; if (l.said !== s) { l.said = s; if (!(o.never && o.never(l))) send({ ev: 'layer', ref: ref, state: s }); } });
        c.on('data', (d) => {
            buf = Buffer.concat([buf, d]);
            while (buf.length >= 5) {
                const n = buf.readUInt32LE(0);
                if (buf.length < 4 + n) break;
                const type = buf[4], body = buf.slice(5, 4 + n);
                buf = buf.slice(4 + n);
                if (type === 0x4a) {
                    const m = JSON.parse(body.toString());
                    if (m.op === 'hello' && /_hud$/.test(String(m.app))) isHud = true;
                    if (isHud) { hud(m, send); continue; }
                    f.log.push({ t: now(), m: m });
                    { const no = (o.refuse && o.refuse(m)) || reserved(m); if (no) { send({ ev: 'error', op: m.op, ref: m.ref, reason: no }); if (f.onMsg) f.onMsg(m); continue; } }
                    if (m.op === 'hello') send(Object.assign({ ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:800x480', preload: 1, canvas: 1, values: 1, text: 1, curves: 1, host_layers: 1, host_hide: 1, render_state: 1, samplers: 1, instances: 1 }, o.hello));
                    else if (m.op === 'layer') { f.layers.set(m.ref, Object.assign({ visible: 1 }, m)); decide(); } else if (m.op === 'set') { const l = f.layers.get(m.ref); if (l) Object.assign(l, m); decide(); } else if (m.op === 'drop') f.layers.delete(m.ref);
                    else if (m.op === 'host') send({ ev: 'hosting', target: m.target, into: m.into, state: 'live' });
                    if (f.onMsg) f.onMsg(m);
                } else if (type === 0x4d) {        // a mesh's points
                    const nv = body.readUInt32LE(8), ni = body.readUInt32LE(12), mask = body[16], by = 3 + (mask & 1 ? 3 : 0) + (mask & 2 ? 2 : 0) + (mask & 4 ? 4 : 0); f.log.push({ t: now(), m: { op: 'mesh', ref: body.readUInt32LE(0), part: body.readUInt32LE(4), nv: nv, ni: ni, mask: mask, bytes: 17 + nv * by * 4 + ni * 2 === body.length, data: body.slice(17).toString('base64') } });
                } else if (type === 0x46) {
                    const rects = body.readUInt16LE(12);
                    (isHud ? f.hudLog : f.log).push({ t: now(), frame: body.readUInt32LE(0), px: body.slice(14 + rects * 8) });
                }
            }
        });
        c.on('error', () => {});
        c.on('close', () => { f.conns.delete(c); if (isHud) { f.hudLayers.clear(); f.hud = ''; return; } f.layers.clear(); f.panel = ''; f.showing = false; f.log.push({ t: now(), gone: 1 }); });
    });
    f.close = () => { f.conns.forEach((c) => c.destroy()); f.server.close(); };
    f.ops = (op) => f.log.filter((e) => e.m && e.m.op === op).map((e) => e.m);
    f.now = now;
    return new Promise((r) => f.server.listen(sock, () => r(f)));
}
module.exports = { start };
