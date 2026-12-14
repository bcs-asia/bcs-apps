// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The turn card's heartbeat, as bcs-nav-map's src/heartbeat.h (the same numbers): entering 500 m 2 beats, 300 m
 * 3 beats, 100 m a beat every 0.9 s until the turn; lub-dub (a strong swell, then a smaller one). scale(now): the
 * card layer's sx / sy about its centre, 1 at rest. */
const PERIOD = 900;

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
        if (z > this.zone) { this.zone = z; this.start = now; this.beats = z === 1 ? 2 : z === 2 ? 3 : -1; }
    }
    beating(now) { return this.beats !== 0 && (this.beats < 0 || now - this.start < this.beats * PERIOD); }
    scale(now) {
        if (!this.beating(now)) return 1;
        const t = ((now - this.start) % PERIOD) / 1000, bump = (x, c, w) => Math.exp(-((x - c) / w) * ((x - c) / w));
        const amp = this.zone >= 3 ? 1 : this.zone === 2 ? 0.85 : 0.7;
        return 1 + amp * (0.11 * bump(t, 0.10, 0.055) + 0.06 * bump(t, 0.32, 0.06));
    }
}

module.exports = { Heartbeat, distanceM, zoneOf, PERIOD };
