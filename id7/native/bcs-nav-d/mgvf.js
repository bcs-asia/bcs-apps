// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * Reads BCS TUBE's picture from the file its decoder (ytdec) writes for the head unit's renderer, and turns each new
 * frame into the 4:2:0 atlas bcs-nav-render takes for a video layer.
 *
 * The file (mgu-render PROTOCOL.md "Video", MGVF): a 64-byte header of u32 words, then nslot frames of w*h*3/2 bytes:
 *   0 magic 0x4656474d "MGVF", 1 version 1, 2 w, 3 h, 4 seq (frames written), 5 slot (the newest), 6 nslot,
 *   7 matrix, 8 range, 9 format (0 I420: Y, U, V planes; 1 NV12: Y, then U/V byte pairs)
 * The writer fills slot (slot+1)%nslot, then stores slot, then seq+1, so a reader that reads the header, then the
 * slot, then the header again and sees the same seq has a whole frame.
 *
 * bcs-nav-render's atlas (PROTOCOL.md "Frames"): Y (w x h), then h/2 rows each U (w/2) then V (w/2) side by side.
 * 1.8.3: the decoder's frame is the centre screen's (up to 1920x720, black bars beside a 16:9 video). Only the video is
 * taken (the bars are left out), for full size cut to the shape the map has there, and made smaller before it is sent:
 * 816x272 or 816x400 at most. The whole frame was up to 2 MB fifteen times a second through the socket, the renderer's
 * packing and the cluster's narrow link, which made everything else on them slower.
 */
const fs = require('fs');

const MAGIC = 0x4656474d;
const HEAD = 64;
const WIDE = { w: 816, h: 272, shape: 1632 / 540 };   // full size (layout.js FULLVIEW)
const FIT = { w: 816, h: 400 };                       // the cluster's map slot, the HUD

/* The header's fields, or null when it is not a frame file this reader takes. */
function parseHeader(b) {
    if (!b || b.length < HEAD || b.readUInt32LE(0) !== MAGIC || b.readUInt32LE(4) !== 1) return null;
    const h = { w: b.readUInt32LE(8), h: b.readUInt32LE(12), seq: b.readUInt32LE(16), slot: b.readUInt32LE(20),
        nslot: b.readUInt32LE(24), format: b.readUInt32LE(36) };
    if (h.w < 16 || h.h < 16 || h.w > 2048 || h.h > 2048 || h.w % 2 || h.h % 2) return null;
    if (h.nslot < 1 || h.nslot > 4 || h.slot >= h.nslot || (h.format !== 0 && h.format !== 1)) return null;
    return h;
}

const down = (n, m) => Math.max(m, Math.floor(n / m) * m);

/* What is taken of a w x h frame with bars px of black at either side, and how big it is sent: wide, the middle in full
 * size's shape; else all of the video. { x, y, w, h (the part, even), ow, oh (multiples of 4) } */
function viewOf(w, h, bars, wide) {
    const x = down(bars, 2) * (bars >= 2 ? 1 : 0), iw = w - 2 * x;
    let cw = iw, ch = h;
    if (wide) { if (iw / h > WIDE.shape) cw = down(h * WIDE.shape, 2); else ch = down(iw / WIDE.shape, 2); }
    const m = wide ? WIDE : FIT, k = Math.min(1, m.w / cw, m.h / ch);
    return { x: x + Math.floor((iw - cw) / 4) * 2, y: Math.floor((h - ch) / 4) * 2, w: cw, h: ch, ow: down(cw * k + 0.5, 4), oh: down(ch * k + 0.5, 4) };
}

/* the black at either side of a frame, the less of the two, looked for in 9 of its rows; w: all of them black */
function barsOf(src, w, h) {
    let m = w;
    for (let r = 1; r < 10; r++) {
        const o = Math.floor(h * r / 10) * w;
        let i = 0;
        while (i < m && i < w / 2 && src[o + i] < 24 && src[o + w - 1 - i] < 24) i++;
        if (i < w / 2) m = Math.min(m, i);
    }
    return m;
}

/* one plane's part to dw x dh: each pixel the mean of the four round its place (as it is, unscaled) */
function plane(src, off, pitch, step, sx, sy, sw, sh, dst, o, dp, dw, dh) {
    if (step === 1 && sw === dw && sh === dh) {
        for (let y = 0; y < dh; y++) { const a = off + (sy + y) * pitch + sx; src.copy(dst, o + y * dp, a, a + dw); }
        return;
    }
    const xs = new Int32Array(dw), more = sw > dw ? step : 0;
    for (let x = 0; x < dw; x++) xs[x] = (sx + Math.min(sw > dw ? sw - 2 : sw - 1, Math.floor(x * sw / dw))) * step;
    for (let y = 0; y < dh; y++) {
        const r = sy + Math.min(sh > dh ? sh - 2 : sh - 1, Math.floor(y * sh / dh)), a = off + r * pitch, b = sh > dh ? a + pitch : a, d = o + y * dp;
        for (let x = 0; x < dw; x++) { const i = xs[x], j = i + more; dst[d + x] = (src[a + i] + src[a + j] + src[b + i] + src[b + j] + 2) >> 2; }
    }
}

/* v (viewOf) of one frame (I420 or NV12, w x h) as the atlas, ow x oh. dst: a Buffer of ow*oh*3/2, reused. */
function toAtlas(src, w, h, format, v, dst) {
    const base = v.ow * v.oh, n = w * h, cw = v.ow >> 1, ch = v.oh >> 1, part = [v.x >> 1, v.y >> 1, v.w >> 1, v.h >> 1];
    plane(src, 0, w, 1, v.x, v.y, v.w, v.h, dst, 0, v.ow, v.ow, v.oh);
    const nv = format === 1, pitch = nv ? w : w >> 1, st = nv ? 2 : 1, at = nv ? n + 1 : n + (w >> 1) * (h >> 1);
    plane(src, n, pitch, st, part[0], part[1], part[2], part[3], dst, base, v.ow, cw, ch);
    plane(src, at, pitch, st, part[0], part[1], part[2], part[3], dst, base + cw, v.ow, cw, ch);
    return dst;
}

/*
 * The file, polled: next() returns {w, h, atlas, seq} when a new frame is there since the last call, null otherwise.
 * moving() tells whether frames came in the last staleMs. The file is opened read-only without following a link and
 * opened again when it is replaced (another inode) or shrinks (a restarted decoder truncates and re-extends it).
 */
class FrameFile {
    constructor(file, opts) {
        const o = opts || {};
        this.file = file;
        this.staleMs = o.staleMs || 2000;
        this.fd = -1;
        this.ino = 0;
        this.head = Buffer.alloc(HEAD);
        this.raw = null;
        this.atlas = null;
        this.seq = -1;
        this.lastNew = 0;
        this.size = null;   // {w, h} of the atlas last made
        this.wide = false;  // full size's shape (viewOf)
        this.bars = -1;     // the black at either side: the least since the decoder started (a dark scene is no bar)
    }

    _open() {
        let st;
        try { st = fs.lstatSync(this.file); } catch (e) { this._close(); return false; }
        if (!st.isFile()) { this._close(); return false; }
        if (this.fd >= 0 && st.ino === this.ino) return true;
        this._close();
        try {
            this.fd = fs.openSync(this.file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
            this.ino = st.ino;
            return true;
        } catch (e) { this.fd = -1; return false; }
    }

    _close() {
        if (this.fd >= 0) { try { fs.closeSync(this.fd); } catch (e) { /* gone */ } }
        this.fd = -1;
        this.ino = 0;
        this.bars = -1;
    }

    _header() {
        try { if (fs.readSync(this.fd, this.head, 0, HEAD, 0) !== HEAD) return null; } catch (e) { return null; }
        return parseHeader(this.head);
    }

    moving(now) { return this.lastNew > 0 && (now || Date.now()) - this.lastNew < this.staleMs; }

    next(now) {
        now = now || Date.now();
        if (!this._open()) { this.seq = -1; return null; }
        const h = this._header();
        if (!h) return null;
        if (h.seq === this.seq) return null;
        const fb = h.w * h.h * 3 / 2;
        if (!this.raw || this.raw.length !== fb) this.raw = Buffer.alloc(fb);
        let n = 0;
        try { n = fs.readSync(this.fd, this.raw, 0, fb, HEAD + h.slot * fb); } catch (e) { return null; }
        if (n !== fb) return null;
        const again = this._header();
        // the writer fills the slot after the newest: ours is safe until nslot-1 more frames (1 slot: any frame) came
        if (!again || ((again.seq - h.seq) >>> 0) >= Math.max(1, h.nslot - 1)) return null;   // overwritten: next tick
        if (((h.seq - this.seq) | 0) < 0 || this.srcW !== h.w || this.srcH !== h.h) this.bars = -1;   // another video
        this.srcW = h.w; this.srcH = h.h;
        if (this.bars < 0 || h.seq % 8 === 0) {
            const m = barsOf(this.raw, h.w, h.h);
            if (m < h.w / 2 && (this.bars < 0 || m < this.bars - 2)) this.bars = m;
        }
        const o = viewOf(h.w, h.h, Math.max(0, this.bars), this.wide);
        const ab = o.ow * o.oh * 3 / 2;
        if (!this.atlas || this.atlas.length !== ab) this.atlas = Buffer.alloc(ab);
        toAtlas(this.raw, h.w, h.h, h.format, o, this.atlas);
        this.seq = h.seq;
        // the first frame after (re)opening counts as moving only once a second one comes
        const first = this.lastNew === 0;
        this.lastNew = now;
        this.size = { w: o.ow, h: o.oh };
        return first ? null : { w: o.ow, h: o.oh, atlas: this.atlas, seq: h.seq };
    }

    close() { this._close(); }
}

module.exports = { MAGIC, HEAD, parseHeader, viewOf, barsOf, toAtlas, FrameFile };
