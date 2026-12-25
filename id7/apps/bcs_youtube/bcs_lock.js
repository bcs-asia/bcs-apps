// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS's lock for the apps beside the BCS Store: what is kept of BCS's answer. The same file in every app (kit/tools/test_lock.js).
 *
 * Closed until BCS has said "open" (2026-12-25; before, open until BCS said "locked"). 'open' is kept, so a car that BCS has opened
 * works on without internet; so is a lock. The files: lock-state ('0' open, '1' locked) and lock-why.
 *
 * Ten taps on the BCS logo open it once for each version of the app, without internet, for a technician on the spot; as in the Store.
 *
 * mkdirSync without { recursive: true }: the head unit's Node 8 does not know it and throws on a folder that is there; with it nothing
 * was ever written, and no lock held. */
const fs = require('fs');
const path = require('path');

const LOCK_COMPONENT_ID = 'bcs-remote-lock';    // in the BCS feed's components: this car is locked
const TAPS_NEEDED = 10;
const TAP_WINDOW_MS = 2000;                     // each tap this soon after the last, or the count starts over

class Lock {
    constructor(o) {
        this.dir = o.dir;
        this.version = String(o.version || '1');
        this.mem = {};                          // what could not be written still counts in this run
        this.taps = 0;
        this.tapAt = 0;
    }

    _read(n) {
        if (this.mem[n] !== undefined) return this.mem[n];
        try { return fs.readFileSync(path.join(this.dir, n), 'utf8').trim(); } catch (e) { return ''; }
    }

    /* Only when it changes; on flash before it counts, whole or not at all (a power cut). */
    _keep(n, v) {
        if (this._read(n) === v) return;
        this.mem[n] = v;
        try {
            if (!fs.existsSync(this.dir)) fs.mkdirSync(this.dir);
            const f = path.join(this.dir, n), fd = fs.openSync(f + '.tmp', 'w');
            try { fs.writeSync(fd, v); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
            fs.renameSync(f + '.tmp', f);
        } catch (e) { /* mem has it */ }
    }

    set(open, why) {
        this._keep('lock-why', open ? '' : why);
        this._keep('lock-state', open ? '0' : '1');
    }

    overridden() { return this._read('lock-override') === this.version; }

    wanted() { return !this.overridden() && this._read('lock-state') !== '0'; }

    /* 'locked' (BCS), 'nostore' (no BCS Store on the car), 'wait' (no answer yet) */
    why() { return this._read('lock-state') === '1' ? this._read('lock-why') || 'locked' : 'wait'; }

    /* True for the tap that opens it. */
    tap() {
        if (!this.wanted()) return false;
        const now = Date.now();
        if (now - this.tapAt > TAP_WINDOW_MS) this.taps = 0;
        this.tapAt = now;
        if (++this.taps < TAPS_NEEDED) return false;
        this.taps = 0;
        this._keep('lock-override', this.version);
        return true;
    }
}

module.exports = { Lock, LOCK_COMPONENT_ID, TAPS_NEEDED, TAP_WINDOW_MS };
