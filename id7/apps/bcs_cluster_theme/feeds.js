// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster: what its left side shows besides the car's own values.
 *   NavFeed     BCS NAV's phone map: is it coming (bcs-nav-map's status.json), its turn card (card.json's ready-made
 *               picture). The map itself goes to the cluster without passing through here (scene.js _host).
 *               Read only, once a second, and only while the page is up.
 *   NavLink     tells BCS NAV's service that our gauges are on the cluster: it then takes its own off (speed, right side
 *               pages, their fonts and pictures out of the renderer's memory) and keeps the map, turn cards and arrival time.
 *               Since 1.6.6 also where our HUD gauges leave room, and its answer: it draws its HUD card small in that corner (beside),
 *               and whether the card now needs the coolant's place (tall).
 *               Since 1.13.0 also that our M start animation comes first (first): a BCS NAV that knows it (bcs-nav-d 0.11.33) draws nothing until it is over;
 *               an older one does not mind it.
 *   MediaFeed   what plays (media_tracker.js; BCS TUBE's: tube_now.js): title, artist, time, album picture. A title the fonts lack (Chinese,
 *               Korean, Tamil...) is drawn once a track by BCS NAV's bcs-nav-guide, where BCS NAV is installed.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const cp = require('child_process');
const { MediaTracker } = require('./media_tracker');
const { Tubes } = require('./tube_now');
const { CARD, TITLE, ART, fonts } = require('./scene');

const MAP_DIR = process.env.BCS_NAV_MAP_DIR || '/run/bcs-nav-map';
const MAP_HOME = process.env.BCS_NAV_MAP_HOME || '/var/opt/bcs-nav-map';
const GUIDE = process.env.BCS_NAV_GUIDE || '/var/opt/bcs-nav-d/current/bcs-nav-guide';
const CARD_FRESH_MS = 15000, MAP_GONE_MS = 2500;

class NavFeed {
    constructor() { this.out = { live: false, msg: '', sub: '', card: null, eta: null, cardId: 0 }; this.seenAt = 0; this.mtime = 0; this.busy = false; }

    /* done(out) when read */
    poll(done) {
        if (this.busy) return;
        this.busy = true;
        const end = () => { this.busy = false; done(this.out); };
        fs.readFile(path.join(MAP_DIR, 'status.json'), 'utf8', (e, txt) => {
            let j = null;
            try { j = e ? null : JSON.parse(txt); } catch (x) { /* being written */ }
            const now = Date.now();
            const live = !!j && (j.state === 'showing' || (j.state === 'starting' && j.reason !== 'waiting for the cluster renderer'));
            if (live) this.seenAt = now;
            const on = live || now - this.seenAt < MAP_GONE_MS;
            if (on) this._card(end); else {
                let there = !!j;
                try { there = there || fs.existsSync(MAP_HOME); } catch (x) { /* no */ }
                this.out = Object.assign({}, this.out, { live: false, card: null, eta: null, msg: there ? 'NO PHONE MAP' : 'BCS NAV NOT INSTALLED', sub: there ? 'Start CarPlay / Android Auto' : 'Get it in the BCS Store' });
                end();
            }
        });
    }

    _card(end) {
        const f = path.join(MAP_DIR, 'card.json');
        fs.stat(f, (e, st) => {
            const mt = e ? 0 : st.mtime.getTime(), old = !mt || Date.now() - mt > CARD_FRESH_MS;
            if (old || mt === this.mtime) { this.out = Object.assign({}, this.out, { live: true }, old ? { card: null, eta: null } : {}); end(); return; }
            fs.readFile(f, 'utf8', (e2, txt) => {
                let j = null;
                try { j = e2 ? null : JSON.parse(txt); } catch (x) { end(); return; }
                this.mtime = mt;
                const px = j && j.kind && j.kind !== 'none' && typeof j.rgba === 'string' ? Buffer.from(j.rgba, 'base64') : null, n = CARD.w * CARD.h * 4;
                const eta = px && j.eta ? Buffer.from(String(j.eta), 'base64') : null;
                let ink = false;                    // (an empty strip: no arrival time)
                if (eta && eta.length === CARD.w * CARD.etaH * 4) for (let i = 3; i < eta.length && !ink; i += 4) ink = eta[i] > 0;
                this.out = { live: true, msg: '', sub: '', card: px && px.length >= n ? px.slice(0, n) : null, eta: ink ? eta : null, cardId: mt };
                end();
            });
        });
    }
}

/* Has a BCS NAV from before 1.8.33 something on the HUD: its map there (status.json hud 1 while it shows), or a turn (card.json,
 * fresh)? Then ours gives way: its big card would stand on our gauges. Read once a second. */
class HudFeed {
    constructor() { this.busy = false; this.on = false; }
    poll(done) {
        if (this.busy) return;
        this.busy = true;
        fs.readFile(path.join(MAP_DIR, 'status.json'), 'utf8', (e, txt) => {
            let j = null;
            try { j = e ? null : JSON.parse(txt); } catch (x) { this.busy = false; return; }   // being written: as before
            const map = !!j && Number(j.hud) === 1 && /^(showing|starting)$/.test(String(j.hud_state || j.state));
            const f = path.join(MAP_DIR, 'card.json');
            fs.stat(f, (e2, st) => {
                const end = (turn) => { this.busy = false; this.on = map || turn; done(this.on); };
                if (e2 || Date.now() - st.mtime.getTime() > CARD_FRESH_MS) { end(false); return; }
                if (st.mtime.getTime() === this.mtime) { end(this.turn); return; }
                fs.readFile(f, 'utf8', (e3, t) => {
                    let c = null;
                    try { c = e3 ? null : JSON.parse(t); } catch (x) { end(!!this.turn); return; }
                    this.mtime = st.mtime.getTime();
                    this.turn = !!c && !!c.kind && c.kind !== 'none';
                    end(this.turn);
                });
            });
        });
    }
}

class MediaFeed {
    constructor(ctx, log, dir) {
        this.log = log;
        this.dir = dir;
        this.tracker = new MediaTracker({ onMediaChange: () => {} });
        this.tube = new Tubes();
        this.want = this.wantCar = false;
        this.key = ''; this.pic = null;
        this.art = null;
        try { this.tracker.start(ctx, log, { skipStalk: true }); } catch (e) { log.info('media: ' + (e.message || e)); }
    }

    /* the page is up, or next to be (the album picture is decoded only then) */
    active(on) { this.want = on; if (!on) { this.tube.drop(); this._car(false); } }
    /* the car's own cover is decoded only where it shows, not beside BCS TUBE's */
    _car(on) { if (on !== this.wantCar) { this.wantCar = on; this.tracker.setWantCover(on); } }

    now() {
        const m = this.tracker.snapshot(Date.now(), false);
        if (this.want) this.tube.poll();
        const tube = this.want ? this.tube.page(m.active && m.playing) : null;
        this._car(this.want && !tube);
        const c = m.cover, title = tube ? tube.title : m.active ? m.title || '' : '', artist = tube ? tube.artist : m.active ? m.artist || '' : '';
        if (tube) this.art = tube.art;
        else if (!c || !m.active) this.art = null;
        else if (!this.art || this.art.id !== c.id) this.art = c.w === ART.w && c.d && c.d.length === ART.w * ART.w * 4 ? { id: c.id, px: c.d.slice(ART.y * ART.w * 4, (ART.y + ART.h) * ART.w * 4) } : null;    // (its middle, as wide as the facet)
        const key = title + '\n' + artist, G = fonts().text.glyphs, plain = Array.from(title + artist).every((x) => G.has(x.codePointAt(0)));
        if (key !== this.key) { this.key = key; this.pic = null; if (!plain && this.want) this._draw(key, title, artist); else if (!plain) this.key = ''; }
        const isNum = (x) => typeof x === 'number' && isFinite(x);
        if (tube) return { title: title, artist: artist, plain: plain, picture: this.pic, art: this.art, pos: tube.pos, dur: tube.dur };
        return { title: title, artist: artist, plain: plain, picture: this.pic, art: this.art,
            pos: isNum(m.elapsedSec) ? Math.floor(m.elapsedSec) : null, dur: isNum(m.totalSec) && m.totalSec > 0 ? Math.floor(m.totalSec) : null };
    }

    _draw(key, title, artist) {
        const f = path.join(this.dir, 'title.rgba');
        cp.execFile(GUIDE, ['--title', f, title, artist, '350'], { timeout: 5000 }, (e) => {
            if (e) { this.log.info('title picture: ' + (e.code || e.message)); return; }
            fs.readFile(f, (e2, px) => { if (!e2 && px.length === TITLE.w * TITLE.h * 4 && this.key === key) this.pic = px; });
        });
    }
}

/* BCS NAV's own socket, and BCS NAV DEV's: one of the two is active. A service from before bcs-nav-d 0.11.28 answers "unknown
 * cmd" and draws on. Said again every SAY_MS; silent for longer, or this app gone: BCS NAV draws all of its own again */
const NAV_SOCKS = (process.env.BCS_NAV_D_SOCK || '/run/bcs-nav-d/ctl.sock,/run/bcs-nav-d/dev.sock').split(','), SAY_MS = 2000, LINK_RETRY_MS = 3000, LET_GO_MS = 220;
class NavLink {
    /* changed(): what BCS NAV says changed (beside, tall) */
    constructor(log, changed) { this.log = log; this.changed = changed || (() => {}); this.on = false; this.hud = null; this.at = 0; this.links = NAV_SOCKS.map((p) => ({ path: p, sock: null, up: false, tryAt: 0, beside: false, tall: false, guides: false })); }
    get beside() { return this.links.some((l) => l.up && l.beside); }
    get guides() { return this.links.some((l) => l.up && l.guides); }
    get tall() { return this.links.some((l) => l.up && l.tall); }

    /* on: our gauges are on the cluster, or about to be; hud: our HUD's corner() while it is there, else null; first: nothing of BCS NAV's before our start animation */
    set(on, now, hud, first) {
        first = on && !!first; if (first !== !!this.first) { this.first = first; this.at = 0; }
        hud = on && hud || null;
        if (String(hud && hud.x + ',' + hud.y) !== String(this.hud && this.hud.x + ',' + this.hud.y)) { this.hud = hud; this.at = 0; }
        if (on !== this.on) { this.on = on; this.at = 0; this.since = now; if (this.log) this.log.info('BCS NAV\'s own gauges: ' + (on ? 'off while ours are on' : 'free again')); }
        if (on) this.links.forEach((l) => this._open(l, now));
        if ((now >= this.at && now - this.at < SAY_MS) || (!on && this.said === false)) return;
        this.at = now; this.said = on;
        this.links.forEach((l) => this._say(l));
        if (!on) this.links.forEach((l) => { if (l.sock) l.sock.end(); });
    }
    /* just asked: BCS NAV needs a moment to let go, so nothing of ours is refused */
    letGo(now) { return this.on && now >= this.since && now - this.since < LET_GO_MS && this.links.some((l) => l.sock); }
    _say(l) { if (l.sock && l.up) try { l.sock.write(JSON.stringify(Object.assign({ cmd: 'cluster', on: this.on }, this.hud ? { hud: this.hud } : {}, this.first ? { first: true } : {})) + '\n'); } catch (e) { /* gone */ } }
    _open(l, now) {
        if (l.sock || (now < l.tryAt && l.tryAt - now <= LINK_RETRY_MS)) return;      // (the car may set its clock back)
        l.tryAt = now + LINK_RETRY_MS;
        const s = net.connect(l.path);
        l.sock = s;
        s.on('connect', () => { l.up = true; this._say(l); });
        let buf = '';
        s.setEncoding('utf8');
        s.on('data', (d) => {                       // its status, on every change and once a second
            buf = (buf + d).slice(-65536);
            const end = buf.lastIndexOf('\n');
            if (end < 0) return;
            const line = buf.slice(buf.lastIndexOf('\n', end - 1) + 1, end);      // (the newest whole one)
            buf = buf.slice(end + 1);
            let j = null;
            try { j = JSON.parse(line); } catch (e) { return; }
            if (!j || j.ev !== 'status' || l.sock !== s) return;
            const beside = j.beside === 1, tall = beside && j.hud_tall === true, guides = beside && j.hud_small === true;
            if (beside === l.beside && tall === l.tall && guides === l.guides) return;
            l.beside = beside; l.tall = tall; l.guides = guides;
            this.changed();
        });
        s.on('error', () => {});
        s.on('close', () => { if (l.sock === s) { l.sock = null; l.up = l.beside = l.tall = l.guides = false; } });
    }
    close() { this.on = false; this.links.forEach((l) => { if (l.sock) l.sock.destroy(); l.sock = null; l.up = false; }); }
}

module.exports = { HudFeed, NavFeed, MediaFeed, NavLink };
