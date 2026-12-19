// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster: what its left side shows besides the car's own values.
 *   NavFeed     BCS NAV's phone map: is it coming (bcs-nav-map's status.json), its turn card (card.json's ready-made
 *               picture). The map itself goes to the cluster without passing through here (scene.js _host).
 *               Read only, once a second, and only while the page is up.
 *   MediaFeed   what plays (media_tracker.js): title, artist, time, album picture. A title the fonts lack (Chinese,
 *               Korean, Tamil...) is drawn once a track by BCS NAV's bcs-nav-guide, where BCS NAV is installed.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { MediaTracker } = require('./media_tracker');
const { CARD, TITLE, ART, fonts } = require('./scene');

const MAP_DIR = process.env.BCS_NAV_MAP_DIR || '/run/bcs-nav-map';
const MAP_HOME = process.env.BCS_NAV_MAP_HOME || '/var/opt/bcs-nav-map';
const GUIDE = process.env.BCS_NAV_GUIDE || '/var/opt/bcs-nav-d/current/bcs-nav-guide';
const CARD_FRESH_MS = 15000, MAP_GONE_MS = 2500;

class NavFeed {
    constructor() { this.out = { live: false, msg: '', sub: '', card: null, cardId: 0 }; this.seenAt = 0; this.mtime = 0; this.busy = false; }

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
                this.out = Object.assign({}, this.out, { live: false, card: null, msg: there ? 'NO PHONE MAP' : 'BCS NAV NOT INSTALLED', sub: there ? 'Start CarPlay or Android Auto navigation' : 'Install BCS NAV from the BCS Store' });
                end();
            }
        });
    }

    _card(end) {
        const f = path.join(MAP_DIR, 'card.json');
        fs.stat(f, (e, st) => {
            const mt = e ? 0 : st.mtime.getTime(), old = !mt || Date.now() - mt > CARD_FRESH_MS;
            if (old || mt === this.mtime) { this.out = Object.assign({}, this.out, { live: true }, old ? { card: null } : {}); end(); return; }
            fs.readFile(f, 'utf8', (e2, txt) => {
                let j = null;
                try { j = e2 ? null : JSON.parse(txt); } catch (x) { end(); return; }
                this.mtime = mt;
                const px = j && j.kind && j.kind !== 'none' && typeof j.rgba === 'string' ? Buffer.from(j.rgba, 'base64') : null, n = CARD.w * CARD.h * 4;
                this.out = { live: true, msg: '', sub: '', card: px && px.length >= n ? px.slice(0, n) : null, cardId: mt };
                end();
            });
        });
    }
}

class MediaFeed {
    constructor(ctx, log, dir) {
        this.log = log;
        this.dir = dir;
        this.tracker = new MediaTracker({ onMediaChange: () => {} });
        this.want = false;
        this.key = ''; this.pic = null;
        this.art = null;
        try { this.tracker.start(ctx, log, { skipStalk: true }); } catch (e) { log.info('media: ' + (e.message || e)); }
    }

    /* the page is up (the album picture is decoded only then) */
    active(on) { if (on !== this.want) { this.want = on; this.tracker.setWantCover(on); } }

    now() {
        const m = this.tracker.snapshot(Date.now(), false), c = m.cover, title = m.active ? m.title || '' : '', artist = m.active ? m.artist || '' : '';
        if (!c || !m.active) this.art = null;
        else if (!this.art || this.art.id !== c.id) this.art = c.w === ART && c.d && c.d.length === ART * ART * 4 ? { id: c.id, px: c.d } : null;
        const key = title + '\n' + artist, G = fonts().text.glyphs, plain = Array.from(title + artist).every((x) => G.has(x.codePointAt(0)));
        if (key !== this.key) { this.key = key; this.pic = null; if (!plain && this.want) this._draw(key, title, artist); else if (!plain) this.key = ''; }
        const isNum = (x) => typeof x === 'number' && isFinite(x);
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

module.exports = { NavFeed, MediaFeed };
