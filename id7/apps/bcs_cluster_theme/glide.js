// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * What moves on the cluster and the HUD, moved from here: up to 60 times a second, and only while something moves.
 *
 * Up to 1.6.3 the renderer's own real-time animations played it. Those run by the cluster's clock against a start stamped by the
 * head unit's: where the two differ (BCS's car, seen again on 2026-12-24; BCS NAV left them in 1.8.14 for the same reason) the
 * start animation is over before it is seen, or never begins, and the revs hang behind. The one animation left there is the
 * dead man's (scene.js _pulse): it must work without this app.
 *
 * Two ways to move: play() runs a track (the start, a page changing); chase() follows what the car says (the revs). Up to 1.6.5 each reading
 * was a track of 60 ms: with readings 100 ms apart the revs stood still a quarter of the time, and were 60 to 80 ms behind. chase() is one
 * movement that never stops between readings: it goes on as fast as they came, for as long as the next one is due, and is drawn to them
 * like a damped spring (no swinging). Steps are counted from a fixed beat, so a late one does not push all after it back.
 */
const STEP_MS = 1000 / 60, SEEN = 0.0008;
const CHASE = { ahead: 0.8, pull: 2.0, soft: 0.012, hard: 0.05, gap: 60, gapMax: 250, least: 0.8, lost: 400, rest: 0.0004 };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ALL = new Set();
const EASE = { linear: (t) => t, ease_in: (t) => t * t * t, ease_out: (t) => 1 - Math.pow(1 - t, 3), ease_in_out: (t) => t * t * (3 - 2 * t) };
const r4 = (v) => Math.round(v * 10000) / 10000;

/* 't:v[,v,v] t:v ...' as the renderer's animate takes them */
function track(keys, interp, at) {
    return { at: at, ease: EASE[interp] || EASE.linear, k: keys.split(' ').map((q) => { const i = q.indexOf(':'); return [Number(q.slice(0, i)), q.slice(i + 1).split(',').map(Number)]; }) };
}
function valueAt(w, now) {
    const t = now - w.at, k = w.k, last = k[k.length - 1];
    if (t >= last[0]) return last[1];
    if (t <= k[0][0]) return k[0][1];
    let i = 1;
    while (k[i][0] <= t) i++;
    const a = k[i - 1], b = k[i], f = w.ease((t - a[0]) / (b[0] - a[0]));
    return a[1].map((v, n) => v + (b[1][n] - v) * f);
}

/* where a chased value is dt ms later (c: see chase()); its spring in steps of 4 ms at most. Since 1.11.0 the lead over the last reading grows ever slower
 * and goes away as softly: a reading that comes late neither stops the bar nor turns it round (up to 1.10.0 the lead ended the moment the next one was
 * due, which was seen as a tremble when the pedal goes down, as a car's readings do not come evenly) */
function follow(c, now) {
    let left = Math.min(200, now - c.t);
    c.t = now;
    const w = clamp(CHASE.pull / c.gap, CHASE.soft, CHASE.hard), T = c.gap * CHASE.ahead;
    while (left > 0) {
        const h = Math.min(4, left), age = now - (left -= h) - c.at, e = Math.exp(-age / T), z = clamp((age - 1.5 * c.gap) / (1.5 * c.gap), 0, 1), k = 1 - z * z * (3 - 2 * z);
        c.v += (w * w * (c.x + c.slope * T * (1 - e) * k - c.p) + 2 * w * (c.slope * e * k - c.v)) * h;
        c.p += c.v * h;
    }
    if (c.p < c.lo || c.p > c.hi) { c.p = clamp(c.p, c.lo, c.hi); c.v = 0; }
    if (now - c.at > 2 * c.gap && Math.abs(c.x - c.p) < CHASE.rest && Math.abs(c.v) < 0.00002) { c.p = c.x; return true; }
    return false;
}

class Glide {
    /* cr: the client; v below: { ref } of one of its values */
    constructor(cr) { this.cr = cr; this.on = new Set(); this.timer = null; this.beat = 0; ALL.add(this); }

    /* the car's newest reading of v (0 to 1); from: where it stands now, when it is not being chased yet */
    chase(v, x, from) {
        const now = Date.now();
        let c = v.chase;
        if (!c) c = v.chase = { p: from === undefined ? x : from, v: 0, x: x, slope: 0, at: now, t: now, gap: CHASE.gap, lo: 0, hi: 1 };
        else {
            const dt = Math.max(4, now - c.at);
            follow(c, now);
            if (dt < CHASE.lost) { const g = Math.min(CHASE.gapMax, dt) - c.gap; c.gap += g * (g > 0 ? 0.5 : 0.2); c.slope = (x - c.x) / Math.max(dt, c.gap * CHASE.least); } else c.slope = 0;
            c.x = x; c.at = now;
        }
        v.way = null; v.next = null;
        this.on.add(v); this.pump();
    }

    play(v, keys, interp) { v.chase = null; v.next = null; v.way = track(keys, interp, Date.now()); this.on.add(v); this.step(); this.pump(); }

    /* a value with a movement of its own (black_unit_01.js Motion): next(now) says it, still() whether it has come to rest */
    drive(v, next, still) { v.way = null; v.chase = null; v.next = next; v.still = still; if (!this.on.has(v)) { this.on.add(v); this.pump(); } }

    moving(v) { return this.on.has(v); }

    /* what it is for good */
    rest(v, x) { v.way = null; v.chase = null; v.next = null; this.on.delete(v); this.send(v, [].concat(x)); }

    stop() { clearTimeout(this.timer); this.timer = null; this.on.forEach((v) => { v.way = null; v.chase = null; v.next = null; }); this.on.clear(); ALL.delete(this); }

    send(v, x) {
        const s = x.map(r4), j = s.join();
        if (v.sent === j) return;
        v.sent = j; v.is = s;
        this.cr.setValue(v.ref, s.length === 1 ? s[0] : s);
    }

    /* every one where it is now, all in one message to the renderer */
    step() {
        const now = Date.now(), s = this.cr.sock, one = s && s.cork && s.uncork;
        if (one) s.cork();
        try {
            this.on.forEach((v) => {
                if (v.next) { this.send(v, [v.next(now)]); if (v.still()) this.on.delete(v); return; }
                if (v.chase) {
                    const still = follow(v.chase, now), p = v.chase.p;
                    if (still || !v.is || Math.abs(p - v.is[0]) >= SEEN / 2) this.send(v, [p]);
                    if (still) this.on.delete(v);          // (kept as it is: the next reading goes on from here)
                    return;
                }
                const x = valueAt(v.way, now), over = now - v.way.at >= v.way.k[v.way.k.length - 1][0];
                if (over || !v.is || x.some((q, i) => Math.abs(q - v.is[i]) >= SEEN)) this.send(v, x);
                if (over) { v.way = null; this.on.delete(v); }
            });
        } finally { if (one) s.uncork(); }
    }

    pump() {
        if (this.timer || !this.on.size) return;
        ALL.add(this);
        const now = Date.now();
        this.beat = this.beat + STEP_MS < now - STEP_MS || this.beat > now ? now + STEP_MS : this.beat + STEP_MS;
        this.timer = setTimeout(() => { this.timer = null; try { this.step(); } catch (e) { this.stop(); return; } this.pump(); }, Math.max(1, Math.round(this.beat - now)));
    }
}

/* long work in this process (an album picture unpacked: a tenth of a second and more on the car) calls this in between: what moves goes on,
 * its values written to the renderer at once */
let breathAt = 0;
function breathe() {
    const now = Date.now();
    if (now - breathAt < STEP_MS - 2) return;
    breathAt = now;
    ALL.forEach((g) => { if (g.on.size) try { g.step(); } catch (e) { g.stop(); } });
}

module.exports = { Glide, track, valueAt, follow, breathe, STEP_MS };
