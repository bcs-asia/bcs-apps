// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * bcs-nav-d: the car side of BCS NAV (iDrive 7). Node 8, no dependencies.
 *
 * It draws, through BCS's cluster renderer (bcs-nav-render, in this repository):
 *   - full size: the phone's map (bcs-nav-map) hosted on the cluster panel between the dials,
 *     on a black backdrop, with our own turn card and arrival time over it;
 *   - the turn card and arrival time on the head-up display;
 *   - BCS TUBE's picture on the cluster (normal or full size) and/or the HUD, only while the car is parked.
 * Normal size with the phone's map is bcs-nav-map's own drawing: this service then draws nothing on the cluster.
 *
 * Inputs
 *   the app       /run/bcs-nav-d/ctl.sock (0660, group tm_oap_app), newline-delimited JSON:
 *                   {"cmd":"hello","app":"1.0.0"}
 *                   {"cmd":"set","cluster":"map|video|off","hud":"map|video|off","size":"normal|full","ring_inset":-60..60,"edge":"tight"|"normal"|"wide","vitals":true|false,
 *                    "card":"top|bottom|off","hud_card":true|false,
 *                    "hud_pct":0|30..85,"hud_x":-400..400,"hud_y":-400..400}   (saved; any subset)
 *                   {"cmd":"drive","parked":true|false}   the app's heartbeat, at least once every 2 s; video only
 *                                                          while a fresh one says parked (no app: no video)
 *                   {"cmd":"lock","on":true|false}        the BCS remote lock (the Store's): nothing drawn
 *                   {"cmd":"cluster","on":true|false}   1.8.31: from BCS CLUSTER, at least once every 6 s: its gauges are on the
 *                                                          cluster. Ours (speed, right side pages) go, the map, the turn cards
 *                                                          and the arrival time stay; silent, off or gone: ours come back
 *                                                          "hud":{"x":..,"y":..} with it (1.8.33): its gauges are on the HUD too, and our
 *                                                          card may go so far left and up in the corner: ours small beside them (layout.js
 *                                                          hudSmall). The status answers beside 1 (this service can), hud_small, hud_tall
 *                                                          "first":true with it (1.8.36): its start animation comes first: nothing of ours, map, cards and HUD, until a
 *                                                          message without it, or it is silent or gone, or firstMs are over
 *                   {"cmd":"status"}
 *                 answers {"ev":"status", ...} (statusOf below) on every change and every 2 s
 *   the guide     /run/bcs-nav-guide/card.json, written by bcs-nav-guide (the navigation's next manoeuvre and
 *                 arrival time, drawn as the card's pixels)
 *   BCS TUBE      /dev/shm/mgu-video-ridetube (mgvf.js), while bcs-youtube-d decodes
 * Output to BCS TUBE's service: /run/bcs-nav-d/video-wanted, touched every second while the cluster wants the
 * picture and the car is parked; bcs-youtube-d 0.5.18+ then keeps decoding with its app in the background (an older
 * one only while BCS TUBE's player is on the centre screen). Gone (or 3 s old): it stops.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const L = require('./layout.js');
const { FrameFile } = require('./mgvf.js');
const { Heartbeat } = require('./heartbeat.js');
const { Vitals } = require('./vitals.js');   // full size's speed and on-board computer page
const { ClusterRender } = require('./vendor/cluster_render_client.js');

const VERSION = (() => { try { return require('./component.json').version; } catch (e) { return '0.0.0'; } })();
const env = process.env;
const OPTS = {
    sock: env.BCS_CLUSTER_SOCK || '/run/bcs-nav-d/ctl.sock',
    sockGroup: env.BCS_CLUSTER_GROUP || 'tm_oap_app',
    stateDir: env.BCS_CLUSTER_STATE || '/var/opt/bcs-nav-d/state',
    layoutFile: env.BCS_CLUSTER_LAYOUT || '/var/opt/bcs-nav-d/layout.json',
    crSock: env.BCS_CLUSTER_CR || '/dev/shm/bcs-nav-render/render.sock',
    videoFile: env.BCS_CLUSTER_VIDEO || '/dev/shm/mgu-video-ridetube',
    cardFile: env.BCS_CLUSTER_CARD || '/run/bcs-nav-guide/card.json',
    // BCS NAV 1.0.2: bcs-nav-map's own card (the phone's guidance first), preferred over the guide's
    mapCardFile: env.BCS_CLUSTER_MAP_CARD || '/run/bcs-nav-map/card.json',
    // 1.6.0: bcs-nav-map's status: whether the phone's map is live
    mapStatusFile: env.BCS_CLUSTER_MAP_STATUS || '/run/bcs-nav-map/status.json',
    mapGoneMs: 2000,
    cardFreshMs: 15000,
    wantFile: env.BCS_CLUSTER_WANT || '/run/bcs-nav-d/video-wanted',
    guideBin: env.BCS_CLUSTER_GUIDE_BIN || path.join(__dirname, 'bcs-nav-guide'),
    exampleDir: env.BCS_CLUSTER_EXAMPLE || '/run/bcs-nav-d/example',
    videoFps: Number(env.BCS_CLUSTER_FPS) || 15,
    driveMs: 2500,
    quietMs: 6000,
    appSettleMs: 3000,
    absentMs: 8000,
    firstMs: 20000,
    shortMs: 3000,
};
const log = (m) => { try { process.stderr.write(new Date().toISOString() + ' ' + m + '\n'); } catch (e) { /* closed */ } };

function readJson(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } }
function writeJson(f, o) {
    try {
        fs.mkdirSync(path.dirname(f), { recursive: true });
    } catch (e) { /* Node 8 before 10.12: no recursive; the unit makes it */ }
    try { fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(f + '.tmp', f); return true; } catch (e) { log('save ' + f + ': ' + e.message); return false; }
}
/* 1.8.32: bcs-nav-render's room for all apps together (its PROTOCOL.md), and what it says past it */
const ROOM = { layers: 96, assets: 32 }, NO_ROOM = /too many (layers|assets)|memory is full/;
function hasInk(b) { for (let i = 3; i < b.length; i += 4) if (b[i]) return true; return false; }
/* BCS NAV 1.0.2: the full-size anchor is see-through: the renderer draws the hosted map just under the lowest layer
 * over its rect (PROTOCOL.md "Hosting from layers"), so 1.0.1's black backdrop hid it (the black middle). Clear
 * pixels at opacity 1 still count as a layer seen over the rect, and the map shows through them. */
const CLEAR = Buffer.alloc(8 * 8 * 4);

class Service {
    constructor(o) {
        this.o = o;
        this.settingsFile = path.join(o.stateDir, 'settings.json');
        this.s = L.clean(readJson(this.settingsFile, {}));
        this.conf = readJson(o.layoutFile, {});
        // BCS's lock: on until the app says otherwise; what it last said holds for the sides drawn before the app is there (early.js)
        this.lockFile = path.join(o.stateDir, 'open');
        this.locked = !fs.existsSync(this.lockFile);
        this.driveAt = 0;
        this.parked = false;
        this.quietAt = 0;          // 1.8.31: BCS CLUSTER's gauges on: last said when, by whom
        this.quietBy = null;
        this.firstAt = 0;          // 1.8.36: BCS CLUSTER's start animation comes first: since when
        this.corner = null;        // 1.8.33: its gauges are on the HUD too: where our card may stand beside them
        this.seenAt = 0;           // 1.8.32: its gauges last seen on the display; absent: it says on, but none of them is there
        this.absent = false;
        // 1.8.34: the sides before the app (early.js): what the app last showed there; since when the app's own values are whole
        this.sideFile = path.join(o.stateDir, 'side.json');
        this.side = cleanSide(readJson(this.sideFile, {}));
        this.earlyAt = 0; this.appAt = 0; this.appReady = false; this.appArt = null;
        this.boot = {};            // seconds after the head unit's start: the map, the first values and whose, the sides on the cluster, the app
        this.short = { refs: new Map(), timer: null, at: 0, tries: 0 };   // 1.8.32: ours refused for want of room: ref -> op
        this.clients = new Set();
        this.card = null;          // {kind, distance, road, arrival, remaining, rgba: Buffer, compact: Buffer}
        this.cardMtime = 0;
        this.cardFrom = '';        // 'map' | 'guide' | 'example' | ''
        this.cardFiles = {};       // file -> {mtime, j}
        this.frames = new FrameFile(o.videoFile);
        this.video = null;         // {w, h} while BCS TUBE's picture moves
        this.layers = {};          // name -> {ref, key}
        this.hosted = false;
        this.mapLive = false;      // 1.6.0: the phone's map is coming (readMap)
        this.mapSeenAt = 0;
        this.hosting = { state: '', reason: '' };
        this.targets = '';
        this.crUp = false;
        this.last = '';
        this.wantTouched = 0;
        this.frameNo = 0;
        this.heart = new Heartbeat();   // the turn card beats as the turn comes closer (heartbeat.js)
        this.beatScale = 1;
        this.cr = new ClusterRender('bcs_nav', o.crSock);
        this.vit = new Vitals(this.cr, log, { onShow: () => this.mark('sides'), titlePicture: (t, a, w, cb) => this.titlePicture(t, a, w, cb) });
        this.vit.first = this.side.page;
        // (the client makes our layers, their pixels and the host again by itself after a reconnect: kept here as they are)
        this.cr.on('ready', () => { this.crUp = true; this.targets = this.cr.targets || ''; log('bcs-nav-render: ' + this.targets); this.apply(); });
        this.cr.on('disconnected', () => { this.crUp = false; this.short.refs.clear(); this.push(); });
        this.cr.on('status', (text) => { try { this.others(String(text || ''), Date.now()); } catch (e) { log('status: ' + e.message); } });
        this.cr.on('hosting', (target, ev) => { if (target === 'map') { this.hosting = { state: ev.state || '', reason: ev.reason || '' }; this.vit.draw(this.vitalsWanted(), Date.now()); this.push(); } });
        this.cr.on('refused', (op, ref, reason) => {
            log('bcs-nav-render refused ' + op + ' ' + (ref || '') + ': ' + reason);
            if (ref && NO_ROOM.test(String(reason))) this.noRoom(op, ref);
            // 1.3.1: a refused host shows in the app (1.3.0's stayed 'asked')
            if (op === 'host' && this.hosted) { this.hosting = { state: 'refused', reason: String(reason || '') }; this.push(); }
        });
    }

    start() {
        this.cr.connect();
        this.listen();
        this.timer = setInterval(() => this.tick(), Math.max(40, Math.round(1000 / this.o.videoFps)));
        // 1.8.9: 60 a second while it beats
        const beat = () => { this.beat(); this.beatTimer = setTimeout(beat, this.beatScale !== 1 ? 16 : 33); };
        beat();
        this.slow = setInterval(() => { if (this.quietBy && !this.saysOn()) this.setQuiet(null); this.askOthers(); this.readCard(); this.touchWant(); this.push(true); }, 1000);
        this.mapTimer = setInterval(() => this.readMap(), 250);   // 1.8.14: the map's start seen within a quarter second
        this.readMap();
        this.readCard();
        log('bcs-nav-d ' + VERSION + ' started: ' + JSON.stringify(this.s));
    }

    stop() {
        clearTimeout(this.short.timer); clearTimeout(this.firstTimer); clearInterval(this.timer); clearInterval(this.slow); clearInterval(this.mapTimer); clearInterval(this.beatTimer);
        try { fs.unlinkSync(this.o.wantFile); } catch (e) { /* none */ }
        if (this.server) this.server.close();
        this.cr.close();
        if (this.tube) this.tube.cr.close();
        this.frames.close();
    }

    /* ---- the app ---- */
    listen() {
        try { fs.unlinkSync(this.o.sock); } catch (e) { /* none */ }
        this.server = net.createServer((c) => this.onClient(c));
        this.server.on('error', (e) => log('ctl.sock: ' + e.message));
        this.server.listen(this.o.sock, () => {
            try { fs.chmodSync(this.o.sock, 0o660); } catch (e) { log('ctl.sock chmod: ' + e.message); }
            const gid = groupId(this.o.sockGroup);
            if (gid !== null) { try { fs.chownSync(this.o.sock, process.getuid ? process.getuid() : 0, gid); } catch (e) { log('ctl.sock chgrp ' + this.o.sockGroup + ': ' + e.message); } }
        });
    }

    onClient(c) {
        this.clients.add(c);
        c.setEncoding('utf8');
        let buf = '';
        c.on('data', (d) => {
            buf += d;
            if (buf.length > 1048576) { c.destroy(); return; }   // (1.8.2: an album picture is 554 KB)
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim();
                buf = buf.slice(i + 1);
                if (!line) continue;
                let m;
                try { m = JSON.parse(line); } catch (e) { this.send(c, { ev: 'error', msg: 'bad json' }); continue; }
                try { this.onCmd(c, m); } catch (e) { log('cmd: ' + (e && e.stack || e)); }
            }
        });
        c.on('error', () => {});
        c.on('close', () => { this.clients.delete(c); if (this.quietBy === c) this.setQuiet(null); });
        this.send(c, this.statusOf());
    }

    onCmd(c, m) {
        switch (m && m.cmd) {
        case 'hello': log('app ' + String(m.app || '?')); this.send(c, this.statusOf()); return;
        case 'set': {
            const next = L.clean(Object.assign({}, this.s, pick(m, ['cluster', 'hud', 'size', 'card', 'hud_card', 'hud_pct', 'hud_x', 'hud_y', 'ring_inset', 'sides', 'edge', 'vitals'])));
            if (JSON.stringify(next) !== JSON.stringify(this.s)) {
                this.s = next;
                writeJson(this.settingsFile, this.s);
                log('settings ' + JSON.stringify(this.s));
                this.apply();
            }
            this.push();
            return;
        }
        case 'vitals':
            if (!this.whose(m, Date.now())) return;
            this.vit.take(m, Date.now());
            if (this.crUp) this.vit.draw(this.vitalsWanted(), Date.now());
            return;
        case 'art':   // 1.8.0: the album picture, once a track
            if (m.early === true) { if (this.appReady) return; } else if (!this.appReady && this.earlyNow(Date.now())) { this.appArt = m; return; }
            this.vit.right.takeArt(m);
            if (this.crUp) this.vit.draw(this.vitalsWanted(), Date.now());
            return;
        case 'drive':
            if (this.crUp) this.vit.draw(this.vitalsWanted(), Date.now());   // 1.4.0: stale values go
            this.driveAt = Date.now();
            if (this.parked !== (m.parked === true)) { this.parked = m.parked === true; log(this.parked ? 'parked' : 'moving'); this.apply(); }
            return;
        case 'lock':
            if (this.locked !== (m.on === true)) { this.locked = m.on === true; log('BCS lock ' + (this.locked ? 'on' : 'off')); this.keepLock(); this.apply(); }
            this.push();
            return;
        case 'cluster':
            if (m.on === true) { this.setQuiet(c, m.hud); this.setFirst(m.first === true); } else if (this.quietBy === c) this.setQuiet(null);
            return;
        case 'status': this.send(c, this.statusOf()); return;
        case 'example': this.example(); return;
        default: this.send(c, { ev: 'error', msg: 'unknown cmd ' + (m && m.cmd) });
        }
    }

    keepLock() {
        try { if (this.locked) fs.unlinkSync(this.lockFile); else fs.writeFileSync(this.lockFile, '1'); } catch (e) { /* not there, or not kept: locked at the next start until the app says */ }
    }

    /* 1.8.34: early.js's values until the app's are whole: its first ones have no speed, gear or engine yet, and would blank what shows */
    earlyNow(now) { return now - this.earlyAt < 4000; }   // (it says so every 2 s at least)
    whose(m, now) {
        if (m.early === true) {
            if (this.appReady) return false;
            this.earlyAt = now;
            this.mark('values', 'early');
            return true;
        }
        if (!this.appReady) {
            if (typeof m.kmh === 'number' && !this.appAt) this.appAt = now;
            const page = m.right && m.right.page, other = !!page && !!this.vit.v && !!this.vit.v.right && this.vit.v.right.page !== page;
            if (this.earlyNow(now) && !other && !(this.appAt && now - this.appAt >= this.o.appSettleMs)) return false;
            if (!this.appAt && this.earlyNow(now)) return false;
            this.mark('values', 'app');
            if (this.appAt) {
                this.appReady = true;
                this.mark('app');
                if (this.appArt) { this.vit.right.takeArt(this.appArt); this.appArt = null; }
                this.push();
            }
        }
        const r = m.right || {}, side = cleanSide({ page: r.page, unit: m.unit, max: m.max, pm: r.page === 'power' ? r.pm : this.side.pm });
        if (this.appReady && side.page && JSON.stringify(side) !== JSON.stringify(this.side)) { this.side = side; writeJson(this.sideFile, side); }
        return true;
    }

    /* into the log and the status (Send logs has both): what came when after the head unit's start */
    mark(what, by) {
        if (this.boot[what] !== undefined) return;
        this.boot[what] = Math.round(require('os').uptime());
        if (by) this.boot.by = by;
        log('start: ' + what + (by ? ' (' + by + ')' : '') + ' ' + this.boot[what] + ' s after the head unit\'s');
    }

    send(c, o) { try { c.write(JSON.stringify(o) + '\n'); } catch (e) { /* gone */ } }

    push(force) {
        const st = this.statusOf(), j = JSON.stringify(st);
        if (!force && j === this.last) return;
        this.last = j;
        this.clients.forEach((c) => this.send(c, st));
    }

    /* 1.8.31 */
    saysOn(now) { return !!this.quietBy && (now || Date.now()) - this.quietAt < this.o.quietMs; }
    quiet(now) { return this.saysOn(now) && !this.absent; }
    /* 1.8.36 */
    first(now) { return this.firstAt > 0 && this.saysOn(now) && (now || Date.now()) - this.firstAt < this.o.firstMs; }
    setFirst(on) {
        if (on === this.firstAt > 0) return;
        this.firstAt = on ? Date.now() : 0;
        log(on ? 'BCS CLUSTER\'s start animation first: nothing of ours until it is over' : 'BCS CLUSTER\'s start animation is over');
        clearTimeout(this.firstTimer);
        if (on) this.firstTimer = setTimeout(() => this.apply(), this.o.firstMs + 50);
        this.apply();
    }
    setQuiet(c, hud) {
        if (!c && this.firstAt) { this.firstAt = 0; clearTimeout(this.firstTimer); }
        const was = !!this.quietBy, at = c && hud && Number.isFinite(hud.x) && Number.isFinite(hud.y) ? { x: hud.x, y: hud.y } : null;
        const moved = JSON.stringify(at) !== JSON.stringify(this.corner);
        this.corner = at;
        if (moved) log(at ? 'BCS CLUSTER\'s gauges are on the HUD: our turn card and arrival time small beside them' : 'the HUD is ours alone again');
        this.quietBy = c; this.quietAt = c ? Date.now() : 0;
        if (was === !!c) { if (moved) this.apply(); return; }
        this.absent = false; this.seenAt = Date.now(); this.short.tries = 0;
        log(c ? 'BCS CLUSTER is on: our own gauges off, map and turn cards stay' : 'BCS CLUSTER is off: our own gauges again');
        if (c) this.vit.free();
        this.apply();
    }

    /* 1.8.32: what the renderer has of every app, asked for (every second) only while it matters: BCS CLUSTER says it is on, or
     * ours do not all fit beside another app's */
    askOthers() { if (this.crUp && (this.quietBy || this.short.refs.size || this.vit.lean)) this.cr.status(); }

    others(text, now) {
        // BCS CLUSTER on, but not one of its gauges on the display (still loading, refused, stopped by the renderer): ours meanwhile
        if (this.quietBy) {
            if (/^layer \d+ \w+ of bcs_cluster_theme\w* on panel,.*: shown/m.test(text)) this.seenAt = now;
            const absent = now - this.seenAt > this.o.absentMs;
            if (absent !== this.absent) {
                this.absent = absent;
                log(absent ? 'BCS CLUSTER says on but shows nothing: our own gauges' : 'BCS CLUSTER shows: our own gauges off');
                if (!absent) this.vit.free();
                this.apply();
            }
        }
        const q = this.short, left = (what) => ROOM[what + 's'] - (text.match(new RegExp('^' + what + ' ', 'gm')) || []).length;
        const layers = left('layer'), assets = left('asset');
        if (q.refs.size) {      // again once there is room, slower each time
            let l = 0, a = 0;
            q.refs.forEach((op) => { if (op === 'layer') l++; else a++; });
            if (now - q.at >= Math.min(60000, this.o.shortMs << Math.min(q.tries, 5)) && layers >= l + 2 && assets >= a) this.again(now);
        } else if (this.vit.lean && layers >= 26 && assets >= 8) { this.vit.setLean(false); q.tries = 0; log('room again in the renderer: the next page made ahead'); }
    }

    /* 1.8.32: one of ours refused as the other apps' and ours together are too many (BCS CLUSTER keeps its own loaded while it does not
     * show). Until 1.8.31 that part of the speed or the right side stayed away until the next start */
    noRoom(op, ref) {
        const q = this.short;
        q.refs.set(ref, op);
        if (q.timer) return;
        q.timer = setTimeout(() => {
            q.timer = null;
            if (this.vit.spare(Array.from(q.refs.keys()))) { q.refs.clear(); return; }      // (only the page made ahead)
            if (!this.vit.lean) this.again(Date.now()); else q.at = Date.now();
        }, 250);
    }

    again(now) {
        const q = this.short;
        q.at = now; q.tries++;
        log('no room for ' + q.refs.size + ' of ours in the renderer: made again, only what shows (' + q.tries + ')');
        Object.keys(this.layers).forEach((n) => { const l = this.layers[n]; if (q.refs.has(l.ref)) { this.cr.drop(l.ref); delete this.layers[n]; } });
        q.refs.clear();
        this.vit.setLean(true);
        this.vit.free();
        this.apply();
    }

    parkedNow(now) { return this.parked && (now || Date.now()) - this.driveAt < this.o.driveMs; }

    statusOf() {
        const p = this.planNow();
        const c = this.card;
        return {
            ev: 'status', version: VERSION, settings: this.s, locked: this.locked, quiet: this.quiet(), render: this.crUp ? 'up' : 'down',
            targets: this.targets, parked: this.parkedNow(),
            video: this.s.cluster !== 'video' && this.s.hud !== 'video' ? 'off' : p.video.length || p.tube ? 'showing' : p.why || 'waiting',
            full: p.host ? (this.hosting.state || 'asked') : 'off', full_reason: p.host ? this.hosting.reason : '',
            guide: c ? { kind: c.kind, distance: c.distance, road: c.road, arrival: c.arrival, remaining: c.remaining, dist_left: c.dist_left } : null,
            guide_running: this.cardMtime > 0, guide_from: this.cardFrom,
            app: this.appReady ? 1 : 0, side: this.side, boot: this.boot,   // 1.8.34
            beside: 1, hud_small: !!this.beside() && !!(p.hudCard || p.hudEta), hud_tall: p.hudTall,
        };
    }

    /* 1.8.0: a title and artist in a script the text atlas lacks, drawn once by the guide from the card's font packs */
    titlePicture(title, artist, w, cb) {
        const file = path.join(this.o.exampleDir, 'title.rgba');
        try { fs.mkdirSync(this.o.exampleDir); } catch (e) { /* there */ }
        require('child_process').execFile(this.o.guideBin, ['--title', file, title, artist, String(w)], { timeout: 5000 }, (err) => {
            if (err) { log('title: ' + err.message); cb(null); return; }
            fs.readFile(file, (e, px) => cb(e ? null : px));
        });
    }

    /* an example card for 10 s (the app's Show example): drawn by the guide's --example, no navigation needed */
    example() {
        const cp = require('child_process');
        cp.execFile(this.o.guideBin, ['--example', this.o.exampleDir, 'right', '300 m', 'Jalan Example', '18:42', '12 min', '18 km'], { timeout: 5000 }, (err) => {
            if (err) { log('example: ' + err.message); return; }
            const j = readJson(path.join(this.o.exampleDir, 'card.json'), null);
            if (!j) return;
            this.exampleUntil = Date.now() + 10000;
            this.exampleCard = j;
            this.cardMtime = -1;
            this.readCard();
            setTimeout(() => { this.cardMtime = -1; this.readCard(); }, 10100);
        });
    }

    /* ---- 1.6.0: is the phone's map coming? ----
     * From bcs-nav-map's status (written when it changes, so its age says nothing; gone with the service): 'showing',
     * or 'starting' with a picture whose place on the cluster is not up yet. On at once, off after mapGoneMs: moving
     * the map between its slot and the panel makes its state jump for a moment. */
    readMap() {
        const j = readJson(this.o.mapStatusFile, null), now = Date.now();
        const live = !!j && (j.state === 'showing' || (j.state === 'starting' && j.reason !== 'waiting for the cluster renderer'));
        if (live) this.mapSeenAt = now;
        const next = live || (this.mapLive && now - this.mapSeenAt < this.o.mapGoneMs);
        if (next === this.mapLive) return;
        this.mapLive = next;
        if (next) this.mark('map');
        log(next ? 'the phone\'s map is live' : 'no map from the phone: the cluster is BMW\'s own');
        this.apply();
    }

    /* ---- the card: bcs-nav-map's (the phone's own guidance, then the route box), else the guide's ---- */
    readFile(f) {
        let st;
        try { st = fs.statSync(f); } catch (e) { delete this.cardFiles[f]; return null; }
        const mt = st.mtime.getTime(), have = this.cardFiles[f];
        if (!have || have.mtime !== mt) this.cardFiles[f] = { mtime: mt, j: readJson(f, null) };
        const c = this.cardFiles[f];
        return Date.now() - c.mtime < this.o.cardFreshMs ? c : null;   // stale: its writer has stopped
    }

    readCard() {
        if (this.exampleCard && Date.now() < this.exampleUntil) {
            if (this.cardMtime === -2) return;
            this.cardMtime = -2;
            this.cardFrom = 'example';
            return this.takeCard(this.exampleCard);
        }
        const m = this.readFile(this.o.mapCardFile), g = this.readFile(this.o.cardFile);
        const has = (c) => c && c.j && c.j.kind && c.j.kind !== 'none';
        const pick = has(m) ? ['map', m] : has(g) ? ['guide', g] : m ? ['map', m] : g ? ['guide', g] : ['', null];
        const mt = pick[1] ? pick[1].mtime : 0;
        if (mt === this.cardMtime && pick[0] === this.cardFrom) return;
        if (pick[0] !== this.cardFrom) log('turn card from ' + (pick[0] || 'nowhere'));
        this.cardMtime = mt;
        this.cardFrom = pick[0];
        this.takeCard(pick[1] ? pick[1].j : null);
    }

    takeCard(j) {
        let card = null;
        if (j && j.kind && j.kind !== 'none' && typeof j.rgba === 'string') {
            const rgba = Buffer.from(j.rgba, 'base64'), compact = Buffer.from(j.compact || '', 'base64');
            // 1.8.2: a road in several lines: a higher card
            const high = (n) => Number.isInteger(n) && n >= L.CARD.h && n <= L.CARD.maxH ? n : L.CARD.h, h = high(j.h), hudH = high(j.hud_h);
            if (rgba.length === L.CARD.w * h * 4) {
                const eta = Buffer.from(j.eta || '', 'base64'), hud = Buffer.from(j.hud || '', 'base64');
                const hudOk = hud.length === L.CARD.w * hudH * 4, foot = hudOk && Number.isInteger(j.hud_eta_h) && j.hud_eta_h > 0 && j.hud_eta_h <= hudH - L.CARD.h ? j.hud_eta_h : 0;
                card = { kind: j.kind, distance: j.distance || '', road: j.road || '', arrival: j.arrival || '', remaining: j.remaining || '',
                    dist_left: j.dist_left || '', rgba: rgba, h: h, hud: hudOk ? hud : rgba, hudH: hudOk ? hudH - foot : h, hudFoot: foot, compact: compact.length === L.CARD.w * L.CARD.compactH * 4 ? compact : null,
                    eta: eta.length === L.CARD.w * L.CARD.etaH * 4 && hasInk(eta) ? eta : null };
            }
        }
        if (card) this.hudPictures(card);
        const wasHud = this.card ? this.card.hud : null;
        const was = this.card ? this.card.rgba : null, wasEta = this.card ? this.card.eta : null;
        this.card = card;
        this.heart.on(card ? card.kind : 'none', card ? card.road : '', card ? card.distance : '', Date.now());
        const etaNow = card ? card.eta : null;
        if (!card !== !was || (card && was && (!card.rgba.equals(was) || !card.hud.equals(wasHud))) || !etaNow !== !wasEta || (etaNow && wasEta && !etaNow.equals(wasEta))) this.apply();
    }

    /* ---- what is drawn ---- */
    /* 1.8.33: BCS CLUSTER's HUD gauges, while it says so */
    beside() { return this.saysOn() ? this.corner : null; }

    planNow() {
        return L.plan({ s: this.s, locked: this.locked || this.first(), parked: this.parkedNow(), video: this.video, card: this.card,
            cardFrom: this.cardFrom, targets: this.targets, conf: this.conf, mapLive: this.mapLive, beside: this.beside() });
    }

    /* a layer by name, made again when its key (target, kind, size) changes; null: dropped */
    layer(name, key, make) {
        const have = this.layers[name];
        if (have && have.key === key) return have.ref;
        if (have) this.cr.drop(have.ref);
        delete this.layers[name];
        if (!key) return 0;
        const ref = make();
        if (ref) this.layers[name] = { ref: ref, key: key };
        return ref;
    }

    hide(name) { const l = this.layers[name]; if (l) this.cr.set(l.ref, { visible: 0 }); }

    /* full size's speed and on-board computer page. 1.6.0: only over our map live on the panel (1.5.0 drew them with
     * the map off too, over the cluster's own, and held the panel, which takes the cluster's own right side off) */
    vitalsWanted() { return !this.locked && !this.quiet() && this.s.size !== 'normal' && (this.s.cluster === 'map' ? this.mapLive : !!this.tube) && this.hosted && this.hosting.state === 'live'; }

    apply() {
        // the picture's shape changes with the size asked: shown again from its first frame in the new one
        const wide = this.s.cluster === 'video' && this.s.size !== 'normal';
        if (wide !== this.frames.wide) { this.frames.wide = wide; this.frames.size = null; this.video = null; }
        if (!this.crUp) { this.push(); return; }
        this.vit.place(this.s.size === 'acc' && this.s.cluster === 'map');   // 1.8.16
        this.vit.prepare(!this.locked && !this.quiet() && this.s.size !== 'normal' && this.s.cluster !== 'off', Date.now());   // 1.8.14
        const p = this.planNow();
        // the backdrop between the dials (full size)
        if (p.full) {
            const r = p.full;
            const ref = this.layer('bg', 'bg2', () => this.cr.image({ target: 'panel', klass: 'content', z: 0, x: r.x, y: r.y, w: r.w, h: r.h, iw: 8, ih: 8, sampling: 'nearest', visible: 1 }));
            if (ref) { this.cr.set(ref, { x: r.x, y: r.y, w: r.w, h: r.h, visible: 1 }); if (!this.layers.bg.sent) { this.cr.pixels(ref, null, CLEAR); this.layers.bg.sent = true; } }
        } else this.hide('bg');
        // the map hosted there
        if (p.host) {
            const r = p.host.rect, q = p.host.part;
            const o = { target: 'map', x: r.x, y: r.y, w: r.w, h: r.h, src_x: q.src_x, src_y: q.src_y, src_w: q.src_w, src_h: q.src_h };
            if (p.host.mask_mode) { o.mask_mode = p.host.mask_mode; o.mask_feather = p.host.mask_feather; }   // 1.3.0 (Cockpit+)
            this.cr.host('panel', o);
            this.hosted = true;
        } else if (this.hosted) { this.cr.unhost('map'); this.hosted = false; this.hosting = { state: '', reason: '' }; }
        this.vit.draw(this.vitalsWanted(), Date.now());
        // the cards
        this.cardLayer('fullTop', p.fullCard && !p.fullCard.compact ? p.fullCard : null, 'panel', false);
        this.cardLayer('fullBottom', p.fullCard && p.fullCard.compact ? p.fullCard : null, 'panel', true);
        // 1.8.3: the turn and the arrival line each its own picture, dark behind the words over the phone's map
        if (this.card && this.card.hudDark !== this.hudDark()) this.hudPictures(this.card);
        this.hudLayer('hudCard', p.hudCard, this.card && this.card.hudTurn, 20);
        this.hudLayer('hudEta', p.hudEta, this.card && this.card.hudEta, 21);
        this.cardLayer('mapCard', p.mapCard, 'map', false);   // 1.3.1: the guide's card in normal size
        this.etaLayer('mapEta', p.mapEta, 'map');
        this.etaLayer('fullEta', p.fullEta, 'panel');
        // BCS TUBE's picture
        this.tubeLayer(p.tube);
        ['map', 'hud'].forEach((t) => {
            const v = p.video.find((x) => x.target === t), name = 'video_' + t;
            // 1.8.3: dropped, not hidden: the display holds two videos, and hidden ones kept the phone's map off it
            // ("too many video buffers on the display", seen on the car)
            if (!v || !this.video) { this.layer(name, ''); return; }
            const vw = this.video.w, vh = this.video.h;
            const ref = this.layer(name, t + ':' + vw + 'x' + vh, () => this.cr.video({ target: t, klass: 'overlay', z: 10, x: v.rect.x, y: v.rect.y, w: v.rect.w, h: v.rect.h,
                vw: vw, vh: vh, fps: this.o.videoFps, exclusive: 1, contend: t === 'map' ? 1 : 0, visible: 1 }));
            if (ref) this.cr.set(ref, { x: v.rect.x, y: v.rect.y, w: v.rect.w, h: v.rect.h, visible: 1 });
        });
        this.touchWant();
        this.push();
    }

    /* the ETA strip (BCS NAV 1.0.2): as a card layer, never beating */
    etaLayer(name, rect, target) {
        if (!rect || !this.card || !this.card.eta) { this.hide(name); return; }
        const ref = this.layer(name, target + ':eta', () => this.cr.image({ target: target, klass: 'overlay', z: 19, x: rect.x, y: rect.y, w: rect.w, h: rect.h,
            iw: L.CARD.w, ih: L.CARD.etaH, sampling: 'bilinear', visible: 1 }));
        if (!ref) return;
        this.cr.set(ref, { x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: 1 });
        if (this.layers[name].px !== this.card.eta) { this.cr.pixels(ref, null, this.card.eta); this.layers[name].px = this.card.eta; }
    }

    /* 1.8.3: BCS TUBE's picture in full size. The renderer draws through a host's dial mask only what another client marks
     * as the hosted target's picture (PROTOCOL.md "Hosting from layers"), as bcs-nav-map does for the map: so it has a
     * connection of its own, there only while it shows */
    tubeLayer(r) {
        if (!r || !this.video) { if (this.tube) { this.tube.cr.close(); this.tube = null; } return; }
        const key = this.video.w + 'x' + this.video.h;
        if (!this.tube) {
            this.tube = { cr: new ClusterRender('bcs_nav_tube', this.o.crSock), ref: 0, key: '' };
            this.tube.cr.on('refused', (op, ref, reason) => log('bcs-nav-render refused BCS TUBE\'s ' + op + ': ' + reason));
            this.tube.cr.connect();
        }
        if (this.tube.key === key) return;
        if (this.tube.ref) this.tube.cr.drop(this.tube.ref);
        this.tube.key = key;
        this.tube.ref = this.tube.cr.video({ target: 'panel', hosted: 'map', klass: 'content', z: 0, x: r.x, y: r.y, w: r.w, h: r.h,
            vw: this.video.w, vh: this.video.h, fps: this.o.videoFps, contend: 0, visible: 1 });
    }

    /* the HUD's two pictures (layout.js hudPicture), made when the card or the dark plate changes */
    // (beside BCS CLUSTER's gauges the phone's map waits under them: no plate)
    hudDark() { return this.s.hud === 'map' && !this.beside(); }
    hudPictures(c) {
        c.hudDark = this.hudDark();
        c.hudTurn = L.hudPicture(c.hud, 0, c.hudH, 0, c.hudDark);
        c.hudEta = c.hudFoot ? L.hudPicture(c.hud, c.hudH, c.hudH + c.hudFoot, (L.HUD_ETA_H - c.hudFoot) / 2, c.hudDark) : null;
    }

    /* it beats about its right foot (px, py), so it never grows out of what the windscreen shows or onto the speed */
    hudLayer(name, r, pic, z) {
        if (!r || !pic) { this.hide(name); return; }
        const ih = pic.px.length / 4 / L.CARD.w, at = { x: r.x, y: r.y, w: r.w, h: r.h, px: L.HUD_CARD_W * r.k, py: r.h, visible: 1 };
        const ref = this.layer(name, 'hud:' + ih, () => this.cr.image(Object.assign({ target: 'hud', klass: 'overlay', z: z, iw: L.CARD.w, ih: ih, sampling: 'bilinear' }, at)));
        if (!ref) return;
        this.cr.set(ref, at);
        if (this.layers[name].px !== pic.px) { this.cr.pixels(ref, null, pic.px); this.layers[name].px = pic.px; }
    }

    cardLayer(name, rect, target, compact) {
        if (!rect || !this.card || (compact && !this.card.compact)) { this.hide(name); return; }
        const ih = compact ? L.CARD.compactH : this.card.h;
        const ref = this.layer(name, target + ':' + ih, () => this.cr.image({ target: target, klass: 'overlay', z: 20, x: rect.x, y: rect.y, w: rect.w, h: rect.h,
            iw: L.CARD.w, ih: ih, sampling: 'bilinear', visible: 1 }));
        if (!ref) return;
        this.cr.set(ref, { x: rect.x, y: rect.y, w: rect.w, h: rect.h, visible: 1 });
        const px = compact ? this.card.compact : this.card.rgba;
        if (this.layers[name].px !== px) { this.cr.pixels(ref, null, px); this.layers[name].px = px; }
    }

    /* the heartbeat: the card layers' size about their centre, 60 times a second while it beats */
    beat() {
        const s = Math.round(this.heart.scale(Date.now()) * 1000) / 1000;
        if (s === this.beatScale) return;
        this.beatScale = s;
        ['fullTop', 'fullBottom', 'hudCard', 'mapCard'].forEach((n) => { const l = this.layers[n]; if (l) this.cr.set(l.ref, { sx: s, sy: s }); });
    }

    /* every video tick: a new frame goes to each video layer shown; the picture stopping hides them */
    tick() {
        const now = Date.now();
        const parked = this.parkedNow(now);   // 1.8.3: moving: no frame is read or made smaller for nothing
        const want = (this.s.cluster === 'video' || this.s.hud === 'video') && !this.locked && parked;
        if (!want) { if (this.video || this.lastParked !== parked) { this.lastParked = parked; this.video = null; this.apply(); } return; }
        const f = this.frames.next(now);
        const moving = this.frames.moving(now);
        const size = moving && this.frames.size ? { w: this.frames.size.w, h: this.frames.size.h } : null;
        if (!size !== !this.video || (size && this.video && (size.w !== this.video.w || size.h !== this.video.h))) { this.video = size; this.apply(); }
        else if (!!this.parkedNow(now) !== !!this.lastParked) this.apply();
        this.lastParked = this.parkedNow(now);
        if (!f || !this.crUp) return;
        this.frameNo++;
        if (this.tube && this.tube.ref && this.tube.cr.frameBytes(this.tube.ref) === f.atlas.length) this.tube.cr.frame(this.tube.ref, f.atlas, this.frameNo);
        ['map', 'hud'].forEach((t) => {
            const l = this.layers['video_' + t];
            if (l && this.cr.frameBytes(l.ref) === f.atlas.length) this.cr.frame(l.ref, f.atlas, this.frameNo);
        });
    }

    /* tells bcs-youtube-d that the cluster wants the picture (fresh: once a second; stale after 3 s) */
    touchWant() {
        const p = this.planNow(), now = Date.now();
        if (p.wantVideo) {
            if (now - this.wantTouched < 900) return;
            this.wantTouched = now;
            try { fs.writeFileSync(this.o.wantFile, String(now)); } catch (e) { log('video-wanted: ' + e.message); }
        } else if (this.wantTouched) {
            this.wantTouched = 0;
            try { fs.unlinkSync(this.o.wantFile); } catch (e) { /* none */ }
        }
    }
}

/* 1.8.34: the sides as the app last had them: the page, the speed's unit and top, the hp bar's top */
function cleanSide(o) {
    const n = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi ? x : undefined;
    return { page: /^(media|power|tyres|gforce|trip|gear|empty)$/.test(o && o.page) ? o.page : undefined, unit: o && o.unit === 'mph' ? 'mph' : 'km/h',
        max: n(o && o.max, 100, 400), pm: n(o && o.pm, 100, 1600) };
}

function pick(o, keys) { const r = {}; keys.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; }

function groupId(name) {
    try {
        const line = fs.readFileSync('/etc/group', 'utf8').split('\n').find((l) => l.split(':')[0] === name);
        return line ? Number(line.split(':')[2]) : null;
    } catch (e) { return null; }
}

if (require.main === module) {
    const svc = new Service(OPTS);
    svc.start();
    setTimeout(speedNames, 90000).unref();
    const end = () => { svc.stop(); setTimeout(() => process.exit(0), 100); };
    process.on('SIGTERM', end);
    process.on('SIGINT', end);
    process.on('uncaughtException', (e) => log('uncaught: ' + (e && e.stack || e)));
}

/* 1.8.6: which speeds (1.8.8: and power, torque) this head unit's software can read, by name, once a start, into the log (Save logs): to find the
 * one BMW's own dial shows. Names alone: nothing is asked of the car */
function speedNames() {
    const file = '/etc/oap/someip/someip-interfaces.json';
    fs.stat(file, (e, st) => {
        if (e || st.size > 32 << 20) return log('speed names: ' + (e ? e.code : 'too big'));
        fs.readFile(file, 'utf8', (err, t) => {
            if (err) return log('speed names: ' + err.code);
            const l = speedsIn(t);
            for (let i = 0; i < l.length; i += 20) log('speed names: ' + l.slice(i, i + 20).join(' '));
            if (!l.length) log('speed names: none');
        });
    });
}
function speedsIn(text) { return Array.from(new Set((text.match(/"[A-Za-z0-9_.]*(?:speed|velocity|power|torque)[A-Za-z0-9_.]*"/gi) || []).map((s) => s.slice(1, -1)))).sort().slice(0, 600); }

module.exports = { Service, OPTS, speedsIn };
