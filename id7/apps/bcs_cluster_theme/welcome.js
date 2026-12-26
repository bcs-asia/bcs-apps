// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster when the car wakes: noticing it, and writing down what the car says from then on.
 *   Wake    the head unit sleeps with this app frozen in it. Two ticks far apart are a sleep; the clock is the one that goes on through it and
 *           that nobody sets (os.uptime), not the time of day, which the car corrects after waking.
 *   Diary   the last wakes: which of the signals we hear came first and when, when the cluster took our picture, when the start and the gauges
 *           showed, or why not. For a photo (Start page) and in wakes.json. Only names and values this app reads anyway; nothing is sent.
 *   Power   the head unit's own power state, every change with the time and what the car did, kept over a sleep: what it says at locking and unlocking is not known.
 */
const fs = require('fs');
const os = require('os');

const AWAY_MS = 60000;         // so long apart: the car slept
const LOG_MS = 90000, KEEP = 3, MOST = 26;

function steady() { try { return os.uptime() * 1000; } catch (e) { return Date.now(); } }
/* ms for a duration, never set by the car, stands still in sleep */
function run() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

class Wake {
    constructor() { this.born = run(); this.last = steady(); this.lastRun = run(); this.whole = false; this.at = null; this.slept = 0; this.heard = null; }
    /* every tick: ms slept if the car just woke, else 0. whole: the head unit itself was asleep (the clock run() stood still), not only this app frozen
     * in a head unit that went on, with a car that may have driven off meanwhile */
    tick() {
        const t = steady(), r = run(), gap = t - this.last, awake = r - this.lastRun;
        this.last = t; this.lastRun = r;
        if (gap < AWAY_MS) return 0;
        this.whole = gap - awake >= AWAY_MS; this.at = r; this.slept = gap; this.heard = t;
        return gap;
    }
    /* the speed is read now: true when it was not for AWAY_MS (counted from when it was last read, asleep or not) */
    speed() { const t = steady(), back = this.heard !== null && t - this.heard >= AWAY_MS; this.heard = t; return back; }
    /* ms since the last waking, Infinity: not since the app started */
    since() { return this.at === null ? Infinity : run() - this.at; }
    /* ms since the last waking or since the app started; and the moment itself (run) */
    from() { return this.at === null ? this.born : this.at; }
    up() { return run() - this.from(); }
}

const short = (v) => {
    let s;
    if (v && typeof v === 'object') { const k = Object.keys(v); s = k.length === 1 ? short(v[k[0]]) : JSON.stringify(v); } else s = String(v);
    return s.replace(/["{}]/g, '').slice(0, 46);
};
class Diary {
    constructor(file, log) {
        this.file = file; this.log = log; this.list = []; this.open = null;
        try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(l)) this.list = l.filter((e) => e && typeof e.head === 'string' && Array.isArray(e.ev)).slice(0, KEEP); } catch (e) { /* none yet */ }
    }
    begin(head) {
        this._save();
        this.open = { head: head, ev: [] }; this.t0 = run(); this.seen = {};
        this.list = [this.open].concat(this.list).slice(0, KEEP);
        this.log.info('wake log: ' + head);
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { this._save(); this.open = null; }, LOG_MS);
        if (this.timer.unref) this.timer.unref();
    }
    /* once for each name, or at every new value (each) */
    note(name, v, each) {
        const e = this.open;
        if (!e || (!each && this.seen[name])) return;
        const text = name + (v === undefined ? '' : ' ' + short(v));
        if (each && this.seen[name] === text) return;
        this.seen[name] = text;
        if (e.ev.length >= MOST) return;
        const ms = Math.round(run() - this.t0);
        e.ev.push([ms, text]);
        this.log.info('wake +' + (ms / 1000).toFixed(1) + ' s: ' + text);
    }
    _save() { if (this.open) try { fs.writeFileSync(this.file, JSON.stringify(this.list)); } catch (e) { this.log.warn('wake log: ' + e.message); } }
    lines() { const l = []; this.list.forEach((e) => { l.push(e.head + ':  ' + (e.ev.map((q) => (q[0] / 1000).toFixed(1) + ' s ' + q[1]).join(',  ') || 'nothing yet')); }); return l; }
}
/* The car's own state (VehicleCondition, as Cockpit+ and its kit read it), by BMW's numbers: 1 to 3 parked, nobody in it; 5 somebody in it, ignition off; 7 ignition on;
 * 8 getting ready to drive; 10 driving; 12 switching off. null: none said */
const CONDITIONS = { PARKEN_BN_NIO: 1, PARKEN_BN_IO: 2, STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG: 3, WOHNEN: 5, PRUEFEN_ANALYSE_DIAGNOSE: 7, FAHRBEREITSCHAFT_HERSTELLEN: 8, FAHREN: 10, FAHRBEREITSCHAFT_BEENDEN: 12 };
const conditionOf = (v) => { const x = v && typeof v === 'object' ? v.statusConditionVehicle : v, n = typeof x === 'number' ? x : CONDITIONS[x]; return n >= 1 && n <= 12 ? n : null; };
/* what a change of it means for the cluster: 'close' BMW's is shutting down, 'open' it starts up, 'enter' somebody gets in, '' nothing. After switching off, 7 alone (12, 7) is
 * no start: that is the way down */
function kombi(was, n) {
    if (was === null || n === null || n === was) return '';
    if (n === 12 || (n <= 5 && was >= 7 && was !== 12)) return 'close';
    if (n === 8 || n === 10 ? was < 8 || was === 12 : n === 7 && was <= 5) return 'open';
    return n === 5 && was <= 3 ? 'enter' : '';
}
/* hear(): writes down every new word of one kind, with the time */
const POWER_KEEP = 14;
class Power {
    constructor(file, log) {
        this.file = file; this.log = log; this.list = [];
        try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(l)) this.list = l.filter((e) => typeof e === 'string').slice(-POWER_KEEP); } catch (e) { /* none yet */ }
    }
    hear(v, head, tail) {
        const s = short(v), kind = s.indexOf('=') > 0 ? s.split('=')[0] : 'unit';
        this.last = this.last || {};
        if (s === this.last[kind]) return;
        this.last[kind] = s;
        this.list = this.list.concat(head + ' ' + s + (tail ? ' (' + tail + ')' : '')).slice(-POWER_KEEP);
        this.log.info('power state: ' + this.list[this.list.length - 1]);
        try { fs.writeFileSync(this.file, JSON.stringify(this.list)); } catch (e) { this.log.warn('power log: ' + e.message); }
    }
    line() { return this.list.length ? 'Power and car state:  ' + this.list.join(',  ') : ''; }
}
/* so many presses of the BC button within so long: BMW's own back until START (a full round of the pages is eight) */
const STOP_PRESSES = 9, STOP_MS = 4000;
class Presses {
    constructor() { this.at = []; }
    press() { const t = run(); this.at = this.at.filter((x) => t - x < STOP_MS).concat(t); if (this.at.length < STOP_PRESSES) return false; this.at = []; return true; }
}
module.exports = { run, steady, Wake, Diary, Power, conditionOf, kombi, Presses, AWAY_MS, STOP_PRESSES, STOP_MS, short };
