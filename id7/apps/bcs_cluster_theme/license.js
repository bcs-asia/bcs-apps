// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS Cluster's license (1.30.0): six months from the first start of this version on a car, then renewed by BCS.
 *
 * Who says: BCS-stats, by the feed the BCS Store keeps in the updater (store_lock.js reads the same state). A component of it named
 * "bcs-lic-cluster-on-20270626" is this car's license and its last day; "...-off-..." is a car BCS has turned off. What it said last is kept, so the
 * car needs no internet in between. As long as BCS-stats has said nothing (an older BCS Store, or no internet yet) the six months count from here.
 *
 *   ok()     false: over, or turned off by BCS      left()   whole days still to go, the last day is 0      code, vin   this car's, as in the feed's address
 * Times are the car's local wall clock written as if it were UTC (data.js ahead). A clock that is not plausible decides nothing. */
const fs = require('fs'), net = require('net'), path = require('path');
const { feedOf, OWN_SOCK, UPDATER_SOCK } = require('./store_lock');

const MONTHS = 6, WARN_DAYS = 3, DAY = 86400000, ZONE = 8 * 3600000;        // (ZONE: the head unit's clock is UTC; Malaysia and Singapore, until the car has said its own time)
const SOONEST = Date.UTC(2026, 11, 20), LATEST = Date.UTC(2090, 0, 1), BACK = 2 * DAY, STEADY_MS = 10 * 60000, CHECK_MS = 90000;
const MARK = /^bcs-lic-cluster-(on|off)-(\d{4})(\d\d)(\d\d)$/;
const CONTACT = 'https://www.instagram.com/bcs_bmwcoding/?hl=en';           // the owner's QR code
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (t) => Math.floor(t / DAY) * DAY;
/* the day so many months later; a day that month does not have: its last (31 Aug + 6: 28 Feb) */
function monthsOn(t, n) { const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth() + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return Date.UTC(y, m, Math.min(d.getUTCDate(), last)); }
const text = (t) => { const d = new Date(t); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };

class License {
    /* o: dir, log, clock() (ms, the car's; null: not said) */
    constructor(o) {
        this.o = o; this.log = o.log || { info() {}, warn() {} };
        this.file = path.join(o.dir, 'license.json');
        this.s = { by: '', end: 0, off: false, seen: 0 };
        this.code = ''; this.vin = '';
        this.from = null;
        try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && typeof j === 'object') { if (Number(j.end) > SOONEST) this.s.end = Number(j.end); this.s.by = j.by === 'bcs' ? 'bcs' : 'car'; this.s.off = j.off === true; this.s.seen = Number(j.seen) || 0; this.code = String(j.code || ''); this.vin = String(j.vin || ''); } } catch (e) { /* the first start */ }
    }
    _keep() {
        const j = JSON.stringify(Object.assign({}, this.s, { code: this.code, vin: this.vin }));
        if (j === this.kept) return;
        try { const fd = fs.openSync(this.file + '.tmp', 'w'); try { fs.writeSync(fd, j); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(this.file + '.tmp', this.file); this.kept = j; } catch (e) { this.log.warn('license: ' + e.message); }
    }
    /* now, or null: no clock to go by. Set back by more than BACK: the latest day seen */
    now() {
        const c = this.o.clock ? this.o.clock() : null, t = c === null || c === undefined ? Date.now() + ZONE : c;
        if (!(t > SOONEST && t < LATEST)) return this.s.seen || null;
        return t < this.s.seen - BACK ? this.s.seen : t;
    }
    /* every now and then (main.js): the six months begin; the latest day is written down once a day, when the clock has gone on steadily for ten minutes */
    tick() {
        const t = this.now(), run = process.uptime() * 1000;
        if (t === null) return;
        if (!this.s.end) { this.s.end = monthsOn(t, MONTHS); this.s.by = 'car'; this.log.info('license: from today to ' + text(this.s.end)); this._keep(); }
        if (!this.from || Math.abs((t - this.from[0]) - (run - this.from[1])) > 120000) this.from = [t, run];
        else if (run - this.from[1] > STEADY_MS && dayOf(t) > this.s.seen) { this.s.seen = dayOf(t); this._keep(); }
    }
    /* a state of the updater */
    hear(st) {
        const f = feedOf(st);
        if (!f) return;
        const q = String(f.label || ''), id = (/[?&]id=([0-9a-f]{8})[0-9a-f-]*/.exec(q) || [])[1], vin = (/[?&]vin=([A-Z0-9]{17})/.exec(q) || [])[1];
        if (id) this.code = id.toUpperCase();
        if (vin) this.vin = vin;
        if (f.status === 'ok') {
            const m = (Array.isArray(st.components) ? st.components : []).filter((c) => c && c.source === f.id).map((c) => MARK.exec(String(c.id))).filter(Boolean)[0];
            if (m) {
                const end = Date.UTC(Number(m[2]), Number(m[3]) - 1, Number(m[4])), off = m[1] === 'off';
                if (this.s.by !== 'bcs' || end !== this.s.end || off !== this.s.off) { this.log.info('license: BCS says ' + (off ? 'off' : 'on') + ', to ' + text(end)); this.s.by = 'bcs'; this.s.end = end; this.s.off = off; }
            }
        }
        this._keep();
    }
    left() { const t = this.now(); return t === null || !this.s.end ? null : Math.round((this.s.end - dayOf(t)) / DAY); }
    ok() { if (this.s.off) return false; const l = this.left(); return l === null || l >= 0; }
    why() { return this.s.off ? 'Turned off by BCS' : 'License expired'; }
    /* the reminder: days to go, or null: none due */
    due() { const l = this.left(); return this.ok() && l !== null && l <= WARN_DAYS ? l : null; }
    until() { return this.s.end ? text(this.s.end) : ''; }

    /* "Check again": the updater reads its sources now, the feed too; each state it says goes to hear(st) for a while */
    check(hear, done) {
        if (this.sock) return;
        const own = this.o.socket ? '' : OWN_SOCK, s = this.sock = net.connect(own && fs.existsSync(own) ? own : this.o.socket || UPDATER_SOCK);
        let buf = '';
        const end = () => { if (this.sock !== s) return; this.sock = null; clearTimeout(t); s.destroy(); done(); }, t = setTimeout(end, CHECK_MS);
        if (t.unref) t.unref();
        s.setEncoding('utf8');
        s.on('connect', () => s.write(JSON.stringify({ op: 'check' }) + '\n'));
        s.on('data', (d) => { buf += d; if (buf.length > 4194304) { end(); return; } let n; while ((n = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, n); buf = buf.slice(n + 1); let m = null; try { m = JSON.parse(l); } catch (e) { continue; } if (m && m.type === 'state') hear(m); } });
        s.on('error', () => {}); s.on('close', end);
    }
}
module.exports = { License, MONTHS, WARN_DAYS, CONTACT, monthsOn, text, DAY };
