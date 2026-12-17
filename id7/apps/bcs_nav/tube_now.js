// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/*
 * BCS NAV 1.8.3: what BCS TUBE plays, for the media page: its title, channel, time and picture.
 *
 * BCS TUBE's sound goes through the car's generic player, whose media signals bring neither its title nor its picture,
 * so BCS TUBE's service (bcs-youtube-d 0.5.21+) writes them for this app alone (our uid, 0600):
 *   /run/bcs-youtube-d/now.json       {id, title, channel, state: preparing|playing|held|paused, pos, dur (ms), at, pic}
 *   /run/bcs-youtube-d/now-<id>.rgb   the picture, SIDE x SIDE RGB, once pic is the id
 * Gone when nothing plays there. Read once a second, and only while the media page is up; the picture once a video.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { cleanMediaText, COVER_SIDE } = require('./media_tracker');

const DIR = process.env.BCS_TUBE_NOW || '/run/bcs-youtube-d';
const STATES = ['preparing', 'playing', 'held', 'paused'];
const isNum = (x) => typeof x === 'number' && isFinite(x);
// the service's clock (CLOCK_MONOTONIC): the head unit's date can jump
function monoMs() { const t = process.hrtime(); return t[0] * 1000 + t[1] / 1e6; }

function parse(text) {
    let j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j || typeof j.id !== 'string' || !/^[\w-]{11}$/.test(j.id) || STATES.indexOf(j.state) < 0) return null;
    const title = cleanMediaText(j.title, 120);
    if (!title) return null;   // not known yet
    return { id: j.id, title: title, artist: cleanMediaText(j.channel, 80), state: j.state, pic: j.pic === j.id,
        pos: isNum(j.pos) && j.pos >= 0 ? j.pos : null, dur: isNum(j.dur) && j.dur > 1000 ? j.dur : null, at: isNum(j.at) ? j.at : monoMs() };
}

class TubeNow {
    constructor(dir) {
        this.dir = dir || DIR;
        this.now = null;
        this.art = null;       // { id, px: base64 }
        this.readAt = 0;
        this.busy = false;
        this.why = '';
    }

    /* asked at every page update: reads at most once a second */
    poll() {
        const t = monoMs();
        if (this.busy || (this.readAt && t - this.readAt < 1000)) return;
        this.readAt = t;
        this.busy = true;
        fs.readFile(path.join(this.dir, 'now.json'), 'utf8', (e, text) => {
            this.now = e ? null : parse(text);
            this.why = e && e.code !== 'ENOENT' ? e.code : '';
            const n = this.now;
            if (!n) this.art = null;
            if (!n || !n.pic || (this.art && this.art.id === n.id)) { this.busy = false; return; }
            fs.readFile(path.join(this.dir, 'now-' + n.id + '.rgb'), (e2, px) => {
                this.busy = false;
                if (e2 || px.length !== COVER_SIDE * COVER_SIDE * 3) { this.why = 'picture: ' + (e2 ? e2.code : px.length + ' bytes'); return; }
                this.art = { id: n.id, px: px.toString('base64') };
            });
        });
    }

    /* the media page's values, or null where the car's own source is what plays. other: the car's player plays a track */
    page(other) {
        const n = this.now;
        if (!n || (other && (n.state === 'paused' || n.state === 'held'))) return null;
        let pos = n.pos;
        if (pos !== null && n.state === 'playing') pos += Math.max(0, monoMs() - n.at);
        if (pos !== null && n.dur !== null) pos = Math.min(pos, n.dur);
        const art = this.art && this.art.id === n.id ? { id: 'tube:' + n.id, w: COVER_SIDE, px: this.art.px } : null;
        return { title: n.title, artist: n.artist, art: art, pos: pos === null ? null : Math.floor(pos / 1000), dur: n.dur === null ? null : Math.floor(n.dur / 1000) };
    }
}

module.exports = { TubeNow, parse, monoMs };
