// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* What tools/mroad_bake.py draws: mroad.js BAKED as a list of quads in one picture, on stdout. */
const path = require('path'), zlib = require('zlib');
const A = path.join(__dirname, '..', 'apps', 'bcs_cluster_theme');
const R = require(path.join(A, process.argv[2] || 'mroad')), S = require(path.join(A, 'shaders')), { fonts, layOut, SIZES } = require(path.join(A, 'scene'));
const quads = [], tex = {}, F = fonts(), M = require(path.join(A, 'mark_msport'));
tex.mark = { w: M.w, h: M.h, lin: 1, px: zlib.inflateSync(Buffer.from(M.px, 'base64')).toString('base64') };
Object.keys(R.TEX || {}).forEach((k) => { const q = R.TEX[k](); tex[k] = { w: q.w, h: q.h, lin: 1, px: q.px.toString('base64') }; });        // (a theme's own pictures)
['mrnum', 'mstext'].forEach((k) => { tex[k] = { w: F[k].w, h: F[k].h, lin: 1, px: Buffer.from(F[k].pixels).toString('base64') }; });
// SHEET's pieces in one picture: the big one, the others side by side under it
const at = {}, names = Object.keys(R.SHEET), big = R.SHEET[names[0]]; let x = 0, H = 0;
at[names[0]] = [0, 0, big.w, big.h];
names.slice(1).forEach((k) => { const q = R.SHEET[k]; at[k] = [x, big.h + 2, q.w, q.h]; x += q.w + 4; H = Math.max(H, q.h); });
Object.keys(R.BAKED).forEach((k) => {
    const b = R.BAKED[k], q = R.place(k, b.r), base = { u_rect: q.u, u_live: [1], u_rev: [1] };
    quads.push({ at: [q.x, q.y, q.w, q.h], fs: b.fs, facet: b.facet ? 1 : 0, max: b.max ? 1 : 0, u: Object.assign({}, base, ...Object.keys(b.u || {}).map((n) => ({ [n]: [].concat(b.u[n]) }))), tex: k === 'mark' ? { u_tex: 'mark' } : b.tex ? { u_tex: b.tex } : {} });
    (b.text || []).forEach((t) => {        // [text, font, right edge, the capitals' middle, their height, how much wider, colour, its width]
        const f = R.FONT[t[1]], a = F[t[1]], s = t[4] * f.line / f.cap, ink = R.inkOf(a, t[0], s), wide = t[7] ? t[7] / (ink.r - ink.l) : t[5], w = 220, h = Math.ceil(s / 2) * 2, n = SIZES.find((z) => z >= t[0].length);
        const x0 = t[2] - ink.r * wide, y0 = Math.round(t[3] - h / 2), X = Math.floor(x0);
        const z = R.place(k, { x: X, y: y0, w: w, h: h });
        quads.push({ at: [z.x, z.y, z.w, z.h], fs: S.LABEL(n, false), max: 1, tex: { u_atlas: t[1] },
            u: Object.assign({}, base, { u_rect: [(z.u[0] - X) / wide, z.u[1] - y0, z.u[2] / wide, z.u[3]], u_page: [1], u_at: [0], u_size: [a.w, a.h], u_s: [s / a.lineHeight], u_k: [2 * a.sdf * s / a.lineHeight * R.SOFT * R.scaleOf(k)], u_color: (t[6] || [249, 251, 252]).map((v) => v / 255).concat(1) }),
            u4: { u_g: layOut(a, t[0], 0, s, 'left', n, t[3] - y0 - s / 2, (x0 - X) / wide) } });
    });
});
if (require.main === module) process.stdout.write(JSON.stringify({ w: 1920, h: 720, sheet: R.SHEET, facet: R.FACET, aw: Math.ceil(big.w / 4) * 4, ah: Math.ceil((big.h + 2 + H) / 4) * 4, at: at, quads: quads, tex: tex }));
