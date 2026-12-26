// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* What tools/msport_bake.py draws: msport.js BAKED as a list of quads in one picture, on stdout. */
const path = require('path'), zlib = require('zlib');
const A = path.join(__dirname, '..', 'apps', 'bcs_cluster_theme');
const MS = require(path.join(A, 'msport')), S = require(path.join(A, 'shaders')), { fonts, layOut } = require(path.join(A, 'scene'));
const quads = [], tex = {}, F = fonts().msnum, M = require(path.join(A, 'mark_msport'));
tex.mark = { w: M.w, h: M.h, px: zlib.inflateSync(Buffer.from(M.px, 'base64')).toString('base64') };
tex.msnum = { w: F.w, h: F.h, lin: 1, px: Buffer.from(F.pixels).toString('base64') };
// the whole panel, one over the other as they stand on it; msport_bake.py cuts out SHEET's two pieces and puts them one under the other
const GAP = 2, at = {}, names = Object.keys(MS.SHEET); let W = 0, H = 0;
names.forEach((k) => { const q = MS.SHEET[k]; at[k] = [0, H, q.w, q.h]; W = Math.max(W, Math.ceil(q.w / 4) * 4); H += q.h + GAP; });
H = Math.ceil(H / 4) * 4;
Object.keys(MS.BAKED).forEach((k) => {
    const b = MS.BAKED[k], q = MS.place(k, b.r), base = { u_rect: q.u, u_live: [1], u_rev: [1] }, u = Object.assign({}, base);
    Object.keys(b.u || {}).forEach((n) => { u[n] = [b.u[n]]; });
    quads.push({ at: [q.x, q.y, q.w, q.h], fs: b.fs, u: u, tex: k === 'mark' ? { u_tex: 'mark' } : {} });
    (b.text || []).forEach((t) => {        // [text, right edge, the capitals' middle, their height, how much wider], as msport.js put()
        const f = MS.FONT.msnum, s = t[3] * f.line / f.cap, w = 90, h = Math.ceil(s / 2) * 2, r = { x: Math.round(t[1] - w), y: Math.round(t[2] - h / 2), w: w, h: h }, p = MS.fit(r), n = 4;
        quads.push({ at: [p.x, p.y, p.w, p.h], fs: S.LABEL(n, false), tex: { u_atlas: 'msnum' },
            u: Object.assign({}, base, { u_rect: [r.x, r.y, r.w / t[4], r.h], u_page: [1], u_at: [0], u_size: [F.w, F.h], u_s: [s / F.lineHeight], u_k: [2 * F.sdf * s / F.lineHeight * MS.FIT.k], u_color: [0.98, 0.985, 1, 1] }),
            u4: { u_g: layOut(F, t[0], Math.round(r.w / t[4]), s, 'right', n, Math.round((h - s) / 2)) } });
    });
});
process.stdout.write(JSON.stringify({ w: 1920, h: 720, sheet: MS.SHEET, aw: W, ah: H, at: at, fit: MS.FIT, quads: quads, tex: tex }));
