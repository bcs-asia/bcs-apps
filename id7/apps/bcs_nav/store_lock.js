// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* A BCS app works only beside an activated BCS Store. The same file in every app (kit/tools/test_lock.js).
 *
 * Both are read from the updater's state (its socket, which every app may read): whether a BCS Store is installed, and BCS's answer for
 * this car, the feed the Store keeps there as an https source (bcs_store src/store.js _shownFeed): it lists "bcs-remote-lock" for a car
 * that is locked. Open only with a Store and an answer without it; what was last known holds in between (bcs_lock.js).
 *
 * Which updater: BCS Updater's when it is on the car (it works for BCS Store where another Store keeps its own updater), else the car's.
 * One that does not answer is left for the other, and asked again later.
 *
 * Light on the car: once it is open, one state is read and the socket closed again, for five minutes.
 *
 *   const sl = new StoreLock({ dir, version, log }); sl.on('change', () => ...); sl.start(); sl.locked(); sl.text('BCS NAV'); sl.tap(); */
const fs = require('fs');
const net = require('net');
const EventEmitter = require('events');
const { Lock, LOCK_COMPONENT_ID } = require('./bcs_lock.js');

const OWN_SOCK = '/dev/shm/bcs-updater/updater.sock', UPDATER_SOCK = '/dev/shm/mgu-updater/updater.sock';
const FEED_BASE = 'https://bcs-stats.bcs-asia.workers.dev/v1/feed.json';    // bcs_store src/bcs_config.js FEED_URL (added with ?id=...)
const STORES = ['bcs_store', 'bcs_store_dev'];
const STORE_SOURCE = /^bcs-asia\/(app-store|developers)$/i;
const AGAIN_MS = 5 * 60 * 1000;
const RETRY_MS = 5000;
const OWN_AGAIN_MS = 60 * 1000;     // BCS Updater did not answer: the car's updater for so long
const GONE_MS = 2 * 60 * 1000;      // a Store that updates itself is away for a moment
const MAX_LINE = 4 * 1024 * 1024;

const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);

function feedOf(st) {
    return list(st && st.sources).find((s) => s.type === 'https' && String(s.label || '').split('?')[0] === FEED_BASE) || null;
}

/* true: a BCS Store is on the car; false: none; null: the updater cannot say yet (it lists an app it did not install itself only once
 * its source is read). */
function hasStore(st) {
    const rows = list(st && st.components);
    if (rows.some((c) => (STORES.indexOf(c.id) >= 0 || STORES.indexOf(c.listedId) >= 0) && c.installed)) return true;
    if (!rows.length || list(st.sources).some((s) => STORE_SOURCE.test(String(s.label || s.repo || '')) && s.status !== 'ok')) return null;
    return false;
}

/* { open, why } or null: this state says nothing new. */
function verdict(st) {
    const store = hasStore(st);
    if (store === false) return { open: false, why: 'nostore' };
    const feed = feedOf(st);
    if (!store || !feed || feed.status !== 'ok') return null;
    const locked = list(st.components).some((c) => c.id === LOCK_COMPONENT_ID && c.source === feed.id);
    return { open: !locked, why: locked ? 'locked' : '' };
}

class StoreLock extends EventEmitter {
    constructor(o) {
        super();
        this.o = o;
        this.own = o.ownSocket || (o.socket ? '' : OWN_SOCK);
        this.car = o.socket || UPDATER_SOCK;
        this.ownAfter = 0;
        this.retryMs = o.retryMs || RETRY_MS;
        this.log = o.log || { info() {}, warn() {} };
        this.againMs = o.againMs === undefined ? AGAIN_MS : o.againMs;
        this.goneMs = o.goneMs === undefined ? GONE_MS : o.goneMs;
        this.lock = new Lock({ dir: o.dir, version: o.version });
        this.sock = null;
        this.timer = null;
        this.gone = null;
        this.was = this._now();
    }

    start() { this._connect(); }

    stop() {
        this.stopped = true;
        clearTimeout(this.timer); clearTimeout(this.gone);
        if (this.sock) this.sock.destroy();
        this.sock = null;
    }

    locked() { return this.lock.wanted(); }

    /* The lock page's two lines. */
    text(app) {
        const why = this.lock.why();
        if (why === 'nostore') return ['BCS Store is not installed', app + ' works only with the BCS Store'];
        if (why === 'wait') return ['Waiting for BCS activation', 'Connect the car to the internet and open the BCS Store'];
        return ['Locked by BCS', 'Activate this car: contact BCS Automotive Solutions'];
    }

    tap() {
        const done = this.lock.tap();
        if (done) { this.log.warn('BCS lock: opened by hand for this version'); this._changed(); }
        return done;
    }

    onState(st) {
        const v = verdict(st);
        if (!v) return;
        if (v.why === 'nostore' && !this.lock.wanted()) {
            if (!this.gone) this.gone = setTimeout(() => { this.gone = null; this._take(v); }, this.goneMs);
            return;
        }
        clearTimeout(this.gone); this.gone = null;
        this._take(v);
        if (v.open && this.againMs) this._rest();
    }

    _take(v) { this.lock.set(v.open, v.why); this._changed(); }

    _now() { return this.lock.wanted() ? this.lock.why() : 'open'; }

    _changed() {
        const now = this._now();
        if (now === this.was) return;
        this.was = now;
        this.log.info('BCS lock: ' + now);
        this.emit('change', now !== 'open');
    }

    /* Open: the socket closed, and read again later. */
    _rest() {
        const s = this.sock;
        this.sock = null;
        if (s) s.destroy();
        this._later(this.againMs);
    }

    _later(ms) {
        clearTimeout(this.timer);
        if (!this.stopped) this.timer = setTimeout(() => this._connect(), ms);
    }

    _connect() {
        if (this.stopped || this.sock) return;
        const own = !!this.own && Date.now() >= this.ownAfter && fs.existsSync(this.own);
        const sock = this.sock = net.connect(own ? this.own : this.car);
        let said = false;
        const mute = own ? setTimeout(() => sock.destroy(), 4 * this.retryMs) : null;       // connected, but no state
        sock.setEncoding('utf8');
        let buf = '';
        sock.on('data', (d) => {
            buf += d;
            if (buf.length > MAX_LINE) { sock.destroy(); return; }
            let nl;
            while (this.sock === sock && (nl = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, nl);
                buf = buf.slice(nl + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m && m.type === 'state') { said = true; clearTimeout(mute); this.onState(m); }
            }
        });
        sock.on('error', () => {});
        sock.on('close', () => {
            clearTimeout(mute);
            if (own && !said) this.ownAfter = Date.now() + OWN_AGAIN_MS;
            if (this.sock === sock) { this.sock = null; this._later(own && !said ? 0 : this.retryMs); }
        });
    }
}

module.exports = { StoreLock, feedOf, hasStore, verdict, FEED_BASE, UPDATER_SOCK, OWN_SOCK };
