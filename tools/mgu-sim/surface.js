'use strict';
/**
 * surface.js - BCS MGU Simulator: one renderer frame (the words an app sends to mgu-render) drawn in software, the
 * size of the app's surface only. What the HMI shows around and under the surface is left transparent: the browser
 * draws its own HMI chrome there. Adapted from the kit's id8/kit/tools/surface.js (JustAnotherPU's app kit, MIT),
 * which draws the whole screen with a grey stand-in for the HMI.
 *
 *   const { drawSurface } = require('./surface');
 *   const { png, w, h, videos } = drawSurface(words, place, kitDir);
 *
 * Approximate, as the kit's: clips are not applied (but for CLEAR), layers and pictures are scaled nearest-pixel,
 * a video is a labelled box (videos: their rects in surface px, so the browser can draw a stand-in over them).
 */
const path = require('path');

function drawSurface(words, place, kitDir, opts) {
    const o = opts || {};
    const { Canvas } = require(path.join(kitDir, 'canvas'));
    const R = require(path.join(kitDir, 'record'));
    const pl = Object.assign({}, place, { x: 0, y: 0 });
    const cv = new Canvas(pl.w, pl.h).clear([0, 0, 0, 0]);
    const videos = [];
    const base = { s: pl.scale, ox: pl.ox || 0, oy: pl.oy || 0 };
    let T = base, clip = null, alpha = 1;
    const X = (x) => x * T.s + T.ox, Y = (y) => y * T.s + T.oy, S = (v) => v * T.s;
    const u = words instanceof Uint32Array ? words : new Uint32Array(words);
    const f = new Float32Array(u.buffer, u.byteOffset, u.length);
    const col = (v) => { const a = R.unpack(v); if (alpha < 1) a[3] = Math.round(a[3] * alpha); return a; };
    const OP = R.OP;
    let i = 0;
    const out = () => ({ w: cv.w, h: cv.h, png: cv.png(o.level == null ? 1 : o.level), videos, canvas: cv });
    while (i < u.length) {
        const op = u[i++];
        switch (op) {
        case OP.CLEAR: {
            const c = R.unpack(u[i]); i += 1;
            const r = clip || [(-T.ox) / T.s, (-T.oy) / T.s, pl.w / T.s, pl.h / T.s];
            if (c[3] === 0) {
                // see-through: the HMI shows there
                const x0 = Math.max(0, Math.round(X(r[0]))), y0 = Math.max(0, Math.round(Y(r[1])));
                const x1 = Math.min(cv.w, Math.round(X(r[0] + r[2]))), y1 = Math.min(cv.h, Math.round(Y(r[1] + r[3])));
                if (x1 > x0) for (let y = y0; y < y1; y++) cv.d.fill(0, (y * cv.w + x0) * 4, (y * cv.w + x1) * 4);
            } else cv.fillRect(X(r[0]), Y(r[1]), S(r[2]), S(r[3]), c);
            break;
        }
        case OP.RECT: cv.fillRect(X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3]), col(u[i + 4])); i += 5; break;
        case OP.GRAD: case OP.CARD: {
            const card = op === OP.CARD, x = f[i], y = f[i + 1], w = f[i + 2], h = f[i + 3], r = card ? f[i + 4] : 0;
            const k = u[i + (card ? 5 : 4)]; i += card ? 6 : 5;
            const st = [];
            for (let s = 0; s < k; s++) st.push([f[i + s * 2], col(u[i + s * 2 + 1])]);
            i += k * 2;
            if (card) cv.card(X(x), Y(y), S(w), S(h), S(r), st); else cv.gradientRect(X(x), Y(y), S(w), S(h), st);
            break;
        }
        case OP.RRECT: cv.roundRect(X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3]), S(f[i + 4]), col(u[i + 5])); i += 6; break;
        case OP.RSTROKE: cv.strokeRoundRect(X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3]), S(f[i + 4]), S(f[i + 5]), col(u[i + 6])); i += 7; break;
        case OP.RAMPRECT: cv.rampRect(X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3]), S(f[i + 4]), R.rampList[u[i + 5]] || ['#fff'], X(f[i + 6]), S(f[i + 7])); i += 8; break;
        case OP.ARC: {
            const flags = u[i + 7], aopts = { round: !!(flags & 1) };
            if (flags & 2) { aopts.ramp = R.rampList[u[i + 8]]; aopts.rampFrom = f[i + 9]; aopts.rampTo = f[i + 10]; }
            cv.arc(X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3]), f[i + 4], f[i + 5], col(u[i + 6]), aopts);
            i += 11; break;
        }
        case OP.LINE: cv.line(X(f[i]), Y(f[i + 1]), X(f[i + 2]), Y(f[i + 3]), S(f[i + 4]), col(u[i + 5])); i += 6; break;
        case OP.QUAD: cv.quad([[X(f[i]), Y(f[i + 1])], [X(f[i + 2]), Y(f[i + 3])], [X(f[i + 4]), Y(f[i + 5])], [X(f[i + 6]), Y(f[i + 7])]], col(u[i + 8])); i += 9; break;
        case OP.TRIS: {
            const k = u[i++];
            for (let t = 0; t < k; t++) { const b = i + t * 9; cv.triangle([[X(f[b]), Y(f[b + 1])], [X(f[b + 3]), Y(f[b + 4])], [X(f[b + 6]), Y(f[b + 7])]], col(u[b + 2])); }
            i += k * 9; break;
        }
        case OP.GLYPHS: {
            const fo = R.atlasById(u[i]), c = col(u[i + 1]), k = u[i + 2]; i += 3;
            if (fo) for (let g = 0; g < k; g++) {
                const b = i + g * 8, gw = f[b + 6] - f[b + 4], gh = f[b + 7] - f[b + 5];
                cv._blit(fo, f[b + 4], f[b + 5], gw, gh, X(f[b]), Y(f[b + 1]), S(f[b + 2] / gw), c);
            }
            i += k * 8; break;
        }
        case OP.LAYER: { const L = R.layerById.get(u[i]); if (L) { const sl = R.softLayer(L); cv.drawImage(sl.d, sl.w, sl.h, X(f[i + 1]), Y(f[i + 2]), S(sl.w), S(sl.h)); } i += 3; break; }
        case OP.IMAGE: { const im = R.imageById.get(u[i + 5]); if (im && im.data) cv.drawImage(im.data, im.w, im.h, X(f[i]), Y(f[i + 1]), S(f[i + 2]), S(f[i + 3])); i += 6; break; }
        case OP.VIDEO: {
            const x = X(f[i]), y = Y(f[i + 1]), w = S(f[i + 2]), h = S(f[i + 3]); i += 6;
            cv.fillRect(x, y, w, h, '#05070c');
            videos.push([Math.round(x), Math.round(y), Math.round(w), Math.round(h)]);
            break;
        }
        case OP.CLIP: clip = [f[i], f[i + 1], f[i + 2], f[i + 3]]; i += 4; break;
        case OP.NOCLIP: clip = null; break;
        case OP.ALPHA: alpha = f[i]; i += 1; break;
        case OP.XF: T = f[i] > 0 ? { s: f[i], ox: f[i + 1], oy: f[i + 2] } : base; i += 3; break;
        default: return out();
        }
    }
    return out();
}

module.exports = { drawSurface };
