// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS CLUSTER follows the BCS Store's remote lock: when BCS locks a Store install from the BCS Store Live dashboard,
 * this app on the same car locks too, and unlocks with it.
 *
 * The Store's lock rides the BCS feed, an https source the Store keeps in the updater (bcs_store src/store.js
 * _shownFeed): the feed lists a component "bcs-remote-lock" for an install that should lock. The updater's state is
 * readable by every app (its socket, no secret needed to read), so this app reads the same answer from the same
 * place and keeps it with the Store's own bcs_lock.js (copied as-is: fails open, keeps the last answer between
 * check-ins, and its one-time logo backdoor - 10 taps on the BCS logo - for a technician on the spot).
 *
 *   const sl = new StoreLock({ dir, log }); sl.on('change', () => ...); sl.start(); sl.locked(); sl.tap();
 */
const net = require('net');
const EventEmitter = require('events');
const { Lock } = require('./bcs_lock.js');

const UPDATER_SOCK = '/dev/shm/mgu-updater/updater.sock';
// bcs_store src/bcs_config.js FEED_URL (the Store adds it with ?id=...&v=...)
const FEED_BASE = 'https://bcs-stats.bcs-asia.workers.dev/v1/feed.json';

/* The BCS feed source in the updater's state, the way the Store finds it (an https source whose label is the feed). */
function feedOf(st) {
    const srcs = (st && Array.isArray(st.sources)) ? st.sources : [];
    return srcs.find((s) => s && s.type === 'https' && String(s.label || '').indexOf(FEED_BASE) === 0) || null;
}

class StoreLock extends EventEmitter {
    constructor(o) {
        super();
        this.o = o || {};
        this.path = this.o.socket || UPDATER_SOCK;
        this.log = this.o.log || { info() {}, warn() {} };
        this.lock = new Lock({ dir: this.o.dir });
        this.sock = null;
        this.timer = null;
        this.was = this.lock.wanted();
        this.feedSeen = false;
    }

    start() { this._connect(); }

    stop() { clearTimeout(this.timer); this.timer = null; if (this.sock) this.sock.destroy(); this.sock = null; this.stopped = true; }

    locked() { return this.lock.wanted(); }

    /* one tap on the BCS logo of the lock screen; true once, when the 10th in a row unlocks this install for good */
    tap() {
        const done = this.lock.tap();
        if (done) { this.log.warn('BCS backdoor used: this install is now permanently exempt from the remote lock'); this._changed(); }
        return done;
    }

    /* the updater's state: only a feed read that worked ("ok") changes what is kept (bcs_lock.js) */
    onState(st) {
        const feed = feedOf(st);
        if (!feed || feed.status !== 'ok') return;
        this.feedSeen = true;
        const rows = (st.components || []).filter((c) => c && c.source === feed.id);
        this.lock.applyFeed(rows);
        this._changed();
    }

    _changed() {
        const now = this.lock.wanted();
        if (now !== this.was) { this.was = now; this.log.info('BCS remote lock ' + (now ? 'on' : 'off')); this.emit('change', now); }
    }

    _connect() {
        if (this.stopped || this.sock) return;
        const sock = net.connect(this.path);
        this.sock = sock;
        sock.setEncoding('utf8');
        let buf = '';
        sock.on('data', (d) => {
            buf += d;
            if (buf.length > 4 * 1024 * 1024) { sock.destroy(); return; }
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, nl);
                buf = buf.slice(nl + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m && m.type === 'state') this.onState(m);
            }
        });
        sock.on('error', () => {});
        sock.on('close', () => {
            if (this.sock === sock) this.sock = null;
            if (!this.stopped) this.timer = setTimeout(() => this._connect(), 5000);
        });
    }
}

module.exports = { StoreLock, feedOf, FEED_BASE, UPDATER_SOCK };
