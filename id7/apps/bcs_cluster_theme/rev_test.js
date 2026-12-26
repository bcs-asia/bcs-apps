// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* PRESS TO REV on the Theme page (1.36.0): while the finger is on it, the revs climb on our gauges without the engine, to see a theme's movement and its shift point standing in P. Only what we draw:
 * nothing goes to the car, and every decision (engine on, asleep, driving) goes on by the car's own revs. Let go: they fall back to the real ones, and the real ones it is again.
 * It ends by itself the moment the car is not standing in P, when the cluster closes, and after MAX_MS */
const EVERY = 33, UP = 2300, DOWN = 4200, HOP = 180, MAX_MS = 20000;
const may = (d, seen) => (!seen ? 'Start the cluster first' : d.gear !== 'P' ? 'Only in P' : d.slow !== true || d.moving === true && d.fresh ? 'Only standing' : '');
class RevTest {
    /* now(): [data.js now(), is the cluster seen]; put(rpm): to the gauges; done(): the car's own again */
    constructor(o) { this.o = o; this.v = null; this.held = false; this.timer = null; }
    get on() { return this.v !== null; }
    may() { const q = this.o.now(); return may(q[0], q[1]); }
    press() {
        if (this.may()) return false;
        const d = this.o.now()[0]; if (this.v === null) this.v = typeof d.rpm === 'number' ? d.rpm : 0;
        this.held = true; this.at = this.was = Date.now(); this.top = false;
        if (!this.timer) this.timer = setInterval(() => { try { this.step(Date.now()); } catch (e) { this.stop(); } }, EVERY);
        return true;
    }
    release() { this.held = false; }
    step(t) {
        const q = this.o.now(); if (may(q[0], q[1])) { this.stop(); return; }
        const dt = Math.max(0, Math.min(0.1, (t - this.was) / 1000)), real = typeof q[0].rpm === 'number' ? q[0].rpm : 0, red = this.o.redline(); this.was = t;
        if (t - this.at > MAX_MS) this.held = false;
        // (up to the redline, and there up and down a little, as a limiter does)
        if (this.held) { if (this.top) { this.v -= HOP * dt * 8; if (this.v < red - HOP) this.top = false; } else { this.v += UP * dt * (0.55 + 0.65 * Math.min(1, this.v / 4000)); if (this.v >= red) { this.v = red; this.top = true; } } }
        else { this.v -= DOWN * dt; if (this.v <= real) { this.stop(); return; } }
        this.o.put(Math.round(this.v));
    }
    stop() { clearInterval(this.timer); this.timer = null; this.held = false; if (this.v === null) return; this.v = null; this.o.done(); }
}
module.exports = { RevTest, may, EVERY, UP, DOWN, MAX_MS };
