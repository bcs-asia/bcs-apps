// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * Reads BCS TUBE's picture from the file its decoder (ytdec) writes for the head unit's renderer, and turns each new
 * frame into the 4:2:0 atlas bcs-cluster-render takes for a video layer.
 *
 * The file (mgu-render PROTOCOL.md "Video", MGVF): a 64-byte header of u32 words, then nslot frames of w*h*3/2 bytes:
 *   0 magic 0x4656474d "MGVF", 1 version 1, 2 w, 3 h, 4 seq (frames written), 5 slot (the newest), 6 nslot,
 *   7 matrix, 8 range, 9 format (0 I420: Y, U, V planes; 1 NV12: Y, then U/V byte pairs)
 * The writer fills slot (slot+1)%nslot, then stores slot, then seq+1, so a reader that reads the header, then the
 * slot, then the header again and sees the same seq has a whole frame.
 *
 * bcs-cluster-render's atlas (PROTOCOL.md "Frames"): Y (w x h), then h/2 rows each U (w/2) then V (w/2) side by side.
 * Its video layers take a width that is a multiple of 4 and at most 1920x720: a wider or taller picture is halved
 * (every other pixel and row) until it fits, and the width is cut to a multiple of 4.
 */
const fs = require('fs');

const MAGIC = 0x4656474d;
const HEAD = 64;
const MAX_W = 1920, MAX_H = 720;

/* The header's fields, or null when it is not a frame file this reader takes. */
function parseHeader(b) {
    if (!b || b.length < HEAD || b.readUInt32LE(0) !== MAGIC || b.readUInt32LE(4) !== 1) return null;
    const h = { w: b.readUInt32LE(8), h: b.readUInt32LE(12), seq: b.readUInt32LE(16), slot: b.readUInt32LE(20),
        nslot: b.readUInt32LE(24), format: b.readUInt32LE(36) };
    if (h.w < 16 || h.h < 16 || h.w > 2048 || h.h > 2048 || h.w % 2 || h.h % 2) return null;
    if (h.nslot < 1 || h.nslot > 4 || h.slot >= h.nslot || (h.format !== 0 && h.format !== 1)) return null;
    return h;
}

/* The atlas size for a w x h picture: halved while over the limits, width cut to a multiple of 4. */
function outSize(w, h) {
    let step = 1;
    while (w / step > MAX_W || h / step > MAX_H) step *= 2;
    const ow = Math.floor(w / step / 4) * 4, oh = Math.floor(h / step / 2) * 2;
    return { w: ow, h: oh, step: step };
}

/* One frame (I420 or NV12, w x h) as the atlas o (outSize). dst: a Buffer of o.w*o.h*3/2, reused. */
function toAtlas(src, w, h, format, o, dst) {
    const ow = o.w, oh = o.h, st = o.step, cw = ow >> 1, ch = oh >> 1;
    // Y
    if (st === 1) {
        for (let y = 0; y < oh; y++) src.copy(dst, y * ow, y * w, y * w + ow);
    } else {
        for (let y = 0; y < oh; y++) {
            const s = y * st * w, d = y * ow;
            for (let x = 0; x < ow; x++) dst[d + x] = src[s + x * st];
        }
    }
    // U and V, side by side per row
    const yBytes = w * h, sw = w >> 1, base = ow * oh;
    for (let y = 0; y < ch; y++) {
        const sy = y * st, d = base + y * ow;
        if (format === 0) {
            const u = yBytes + sy * sw, v = yBytes + (sw * (h >> 1)) + sy * sw;
            if (st === 1) { src.copy(dst, d, u, u + cw); src.copy(dst, d + cw, v, v + cw); }
            else for (let x = 0; x < cw; x++) { dst[d + x] = src[u + x * st]; dst[d + cw + x] = src[v + x * st]; }
        } else {
            const uv = yBytes + sy * w;
            for (let x = 0; x < cw; x++) { const p = uv + x * st * 2; dst[d + x] = src[p]; dst[d + cw + x] = src[p + 1]; }
        }
    }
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
        const o = outSize(h.w, h.h);
        const ab = o.w * o.h * 3 / 2;
        if (!this.atlas || this.atlas.length !== ab) this.atlas = Buffer.alloc(ab);
        toAtlas(this.raw, h.w, h.h, h.format, o, this.atlas);
        this.seq = h.seq;
        // the first frame after (re)opening counts as moving only once a second one comes
        const first = this.lastNew === 0;
        this.lastNew = now;
        this.size = { w: o.w, h: o.h };
        return first ? null : { w: o.w, h: o.h, atlas: this.atlas, seq: h.seq };
    }

    close() { this._close(); }
}

module.exports = { MAGIC, HEAD, parseHeader, outSize, toAtlas, FrameFile };
