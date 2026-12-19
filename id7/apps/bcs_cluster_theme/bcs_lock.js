'use strict';
/* BCS remote lock: a safety switch BCS can flip for one install (or every install) from the BCS Store Live dashboard,
 * with no new app release - the App itself cannot reach the internet on a head unit (see bcs_stats.js), so like the
 * BCS feed and self-reactivation before it, this rides the one channel that does reach it: the native updater
 * polling a BCS-controlled URL the App added as a hidden source, and the App reading the answer back out of state.
 *
 * This file is meant to be copied as-is into any other BCS app (BCS RevCore, BCS Sound, BCS YouTube, ...): it has no
 * dependency on bcs_store itself, only Node's fs/path and a data directory to keep its small local files in. Each
 * app wires LOCK_COMPONENT_ID detection into its own feed-reading code the same way bcs_store does (store.js's
 * _shownFeed) and renders its own lock screen from wanted().
 *
 * Fails open, on purpose: until the App has actually heard from the feed at least once, or whenever it cannot reach
 * it, wanted() is false. A car that has never had the chance to check in is never locked out by a guess, and a
 * network hiccup never locks a car that was never told to be. Only an explicit "locked" answer, once received and
 * cached locally, keeps the lock in effect between check-ins (so later going properly offline does not quietly
 * un-lock it either) - updated every time the feed is read again, in either direction.
 *
 * The backdoor: tapping the BCS logo TAPS_NEEDED times, each within TAP_WINDOW_MS of the last, grants this one
 * install a standing exemption from the remote lock - permanent, not a timer, because the point is to get a
 * technician unstuck without needing a working internet connection right then. It can only ever happen once per
 * install: the moment it fires it writes its own marker and never fires again, so finding out the tap sequence once
 * is not a standing bypass for that car. BCS can still see (and plan around) a car that used it - log a line
 * wherever this app logs, same as any other local event.
 */
const fs = require('fs');
const path = require('path');

const LOCK_COMPONENT_ID = 'bcs-remote-lock';   // present in the feed's components: this install should lock; absent: should not
const TAPS_NEEDED = 10;
const TAP_WINDOW_MS = 2000;      // each tap must follow the last within this long, or the count starts over

class Lock {
    constructor(opts) {
        const o = opts || {};
        // a function, like bcs_stats.js's Stats.version: resolved fresh every call, not captured once, so a test
        // fixture that reassigns the data directory after construction (tools/test_store.js's app._dataDir) is honoured
        this.dir = typeof o.dir === 'function' ? o.dir : () => o.dir;
        this._taps = 0;
        this._tapAt = 0;
    }

    _file(n) { return path.join(this.dir(), n); }

    _read(n) { try { return fs.readFileSync(this._file(n), 'utf8').trim(); } catch (e) { return ''; } }

    _write(n, v) {
        try {
            // (BCS CLUSTER: the head unit's Node 8 has no "recursive": mkdirSync threw on the folder already there, and
            // nothing was ever written, so the lock never held)
            if (!fs.existsSync(this.dir())) fs.mkdirSync(this.dir());
            const f = this._file(n), fd = fs.openSync(f + '.tmp', 'w');
            try { fs.writeSync(fd, v); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }   // (it holds over a power cut)
            fs.renameSync(f + '.tmp', f);
        } catch (e) { /* best-effort, like every other local marker this app keeps */ }
    }

    /* True once this install has used its one-time backdoor (store_ui.js's logo tap): from then on wanted() is
     * always false, whatever the feed says, and tap() always returns false - the sequence is spent, not reusable. */
    overridden() { return this._read('lock-override') === '1'; }

    /* Whether c (one of the feed's raw components, before anything strips it for display) is the lock marker - the
     * caller removes it from what it shows the same way it already removes news items, and calls applyFeed with
     * the full list so a car that was locked and is no longer is updated as promptly as one that just got locked. */
    isMarker(c) { return !!c && c.id === LOCK_COMPONENT_ID; }

    /* Called once per feed read with its raw components (or an empty/missing list when the feed itself is down or
     * not yet reached - that is exactly the "fails open" case, since an absent marker reads as unlocked). Persists
     * what was just seen so wanted() reflects it until the next read, then returns the state just recorded. */
    applyFeed(components) {
        const locked = Array.isArray(components) && components.some((c) => this.isMarker(c));
        this._write('lock-state', locked ? '1' : '0');
        return locked;
    }

    /* The effective lock state right now: the override wins outright, otherwise the last state applyFeed recorded
     * (false before the first-ever successful read - see the file header). */
    wanted() {
        if (this.overridden()) {
            return false;
        }
        return this._read('lock-state') === '1';
    }

    /* One logo tap. Returns true exactly once in this install's lifetime: the tap that completes the sequence for
     * the first time, which is also the moment it writes lock-override and spends the backdoor for good. Every
     * other call (too few taps so far, too slow, or already spent) returns false. */
    tap() {
        if (this.overridden()) {
            return false;
        }
        const now = Date.now();
        if (now - this._tapAt > TAP_WINDOW_MS) {
            this._taps = 0;
        }
        this._tapAt = now;
        this._taps += 1;
        if (this._taps < TAPS_NEEDED) {
            return false;
        }
        this._taps = 0;
        this._write('lock-override', '1');
        return true;
    }
}

module.exports = { Lock, LOCK_COMPONENT_ID, TAPS_NEEDED, TAP_WINDOW_MS };
