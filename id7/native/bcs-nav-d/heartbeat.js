// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The turn card's impulse, as bcs-nav-map's src/heartbeat.h (the same numbers; 1.2.3, it was a repeating lub-dub):
 * one impulse when the card turns amber (entering 300 m) and one when it turns red (entering 100 m), a fast swell
 * easing back to rest, never bouncing back. scale(now): the card layer's sx / sy about its centre, 1 at rest. */
const PERIOD = 900;   // kept for the exports
const IMPULSE_MS = 600;

function distanceM(s) {
    const m = /^\s*(\d+(?:[.,]\d+)?)\s*(km|mi|ft|yd|m)\b/i.exec(String(s || ''));
    if (!m) return -1;
    const v = Number(m[1].replace(',', '.')), k = { km: 1000, m: 1, mi: 1609.344, ft: 0.3048, yd: 0.9144 }[m[2].toLowerCase()];
    return Math.round(v * k);
}
const zoneOf = (m) => (m < 0 ? 0 : m <= 100 ? 3 : m <= 300 ? 2 : m <= 500 ? 1 : 0);

class Heartbeat {
    constructor() { this.kind = ''; this.road = ''; this.zone = 0; this.beats = 0; this.lastM = -1; this.start = 0; }
    on(kind, road, distance, now) {
        const m = distanceM(distance), live = !!kind && kind !== 'none', z = live ? zoneOf(m) : 0;
        if (kind !== this.kind || road !== this.road || (m >= 0 && this.lastM >= 0 && m > this.lastM + 50)) { this.zone = 0; this.beats = 0; }
        this.kind = kind; this.road = road;
        if (m >= 0) this.lastM = m;
        if (!live) { this.zone = 0; this.beats = 0; return; }
        if (z > this.zone) { this.zone = z; this.start = now; this.beats = z >= 2 ? 1 : 0; }
    }
    beating(now) { return this.beats !== 0 && now - this.start < IMPULSE_MS; }
    scale(now) {
        if (!this.beating(now)) return 1;
        const t = (now - this.start) / 1000, a = this.zone >= 3 ? 0.16 : 0.12;
        const q = t / (IMPULSE_MS / 1000), tail = 1 - q * q * q * q;   // to exactly 1, no step
        return 1 + a * (1 - Math.exp(-t / 0.04)) * Math.exp(-t / 0.17) * tail;
    }
}

module.exports = { Heartbeat, distanceM, zoneOf, PERIOD, IMPULSE_MS };
