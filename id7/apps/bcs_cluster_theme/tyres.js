// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The page TYRES of every theme (1.36.0, the owner's order: "same like our BCS NAV, car icon showing 4 tyres"): BCS NAV's car from above (tyre_car.js), each tyre green, orange (over 10 % under the car's
 * own target) or red (over 20 %), its pressure in the same colour when it is low, its temperature under that. In the panel's own pixels. Three layers: the car (shaders.js PICTURE), the pressures (shaders.js LABEL u_warn),
 * the small writing.
 * at: { x, y: the car's middle; k: its size, 1 as in BCS NAV; num, txt: [font, its cap height a line]; ink; unit: is the unit written under the car?; o: the writing's options;
 *   lend: { p, s, car, tex }: none of the three is a layer of its own but these, of pages that are never up together with this one (tex: car's own picture). M ROAD is full: the renderer has 64 layers an app } */
const CAR = require('./tyre_car'), S = require('./shaders');
function build(s, fx, at) {
    const cr = s.cr, k = at.k, w = Math.round(92 * k / 2) * 2, h = Math.round(200 * k / 2) * 2, page = 'tyres', half = w / 2 + 12 * k, tex = cr.asset({ target: 'panel', w: CAR.W, h: CAR.H, sampling: 'bilinear' });
    s.ty = { tex: tex, levels: '0000', on: false, lent: [] }; s.later(page, tex, () => { s.ty.sent = s.ty.levels; return CAR.carPixels(s.ty.levels.split('').map(Number)); });
    const c = [Math.round(at.x - w / 2), Math.round(at.y - h / 2), w, h];
    if (at.lend) { const l = s.L[at.lend.car]; l.page += ' ' + page; s.ty.car = { l: l, name: at.lend.car, mine: c, own: l.at, tex: at.lend.tex }; }
    else cr.bind(fx('ty_car', { x: c[0], y: c[1], w: w, h: h }, 5, S.PICTURE, { u_dark: 0 }, ['page'], page), 'u_tex', tex);
    const wide = 2 * Math.round(half + 110 * k), high = 2 * Math.round(130 * k), r = [Math.round(at.x - wide / 2), Math.round(at.y - high / 2), wide, high], wheel = (i) => high / 2 + (CAR.WHEELS[i >> 1] - 50) * 2 * k, places = (y, name) => [0, 1, 2, 3].reduce((o, i) => { o[name + i] = [wide / 2 + (i % 2 ? half : -half), wheel(i) + y * k, i % 2 ? 'left' : 'right']; return o; }, {});
    const put = (name, lend, f, parts, cap, a) => {
        const size = Math.round(cap * k / f[1] * 100) / 100, ink = at.ink.concat(a);
        if (!lend) { s.group(name, f[0], r, ink, parts, Object.assign({ page: page, n: 40, at: 0.6, size: size }, at.o)); s.ty[name] = name; return; }
        const l = s.L[lend], g = { layer: lend, parts: parts }, other = Object.keys(s.G).filter((q) => s.G[q].layer === lend); Object.keys(parts).forEach((q) => { s.G[q] = g; }); l.page += ' ' + page; s.ty[name] = lend;
        s.ty.lent.push({ l: l, mine: { r: r, size: size, geo: { at: r, rect: r, k: 2 * l.font.sdf * size / l.font.lineHeight, color: ink } }, own: { r: l.r, size: l.size, geo: l.geo }, keys: [Object.keys(parts), other] });
    };
    put('ty_p', at.lend && at.lend.p, at.num, places(-14, 'typ'), 26, 1); put('ty_s', at.lend && at.lend.s, at.txt, Object.assign(places(21, 'tyt'), at.unit ? { tyu: [wide / 2, high - 13 * k, 'center'] } : {}), 15.5, 0.86);
}
/* the lent layers to this page, or back to their own; before anything is said on them (the page is clear at that moment) */
function turn(s) {
    const on = s.page === 'tyres'; if (!s.ty || s.ty.on === on) return; s.ty.on = on;
    { const q = s.ty.car; if (q) { const a = on ? q.mine : q.own; s.cr.set(q.l.ref, { x: a[0], y: a[1], w: a[2], h: a[3] }); s.cr.bind(q.l.ref, 'u_tex', on ? s.ty.tex : q.tex); s._want(q.name, on); } }
    s.ty.lent.forEach((q) => {
        const l = q.l, to = on ? q.mine : q.own, g = to.geo, a = g.at; l.r = to.r; l.size = to.size; s.cr.set(l.ref, { x: a[0], y: a[1], w: a[2], h: a[3] }); s.cr.uniform(l.ref, 'u_rect', g.rect);
        s.cr.uniform(l.ref, 'u_s', [to.size / l.font.lineHeight]); s.cr.uniform(l.ref, 'u_k', [g.k]); s.cr.uniform(l.ref, 'u_color', g.color); if (!on) s.cr.uniform(l.ref, 'u_warn', [0, 0, 0, 0]);
        const k = q.keys[on ? 0 : 1]; if (k.length) s._sayAll(s.G[k[0]]);
    });
    if (on) delete s.said[s.ty.ty_p + '.u_warn'];
}
function draw(s, d) {
    if (!s.ty) return;
    const l = d.tyres || [], lv = [0, 1, 2, 3].map((i) => (l[i] && l[i][3]) || 0), key = lv.join(''); s.ty.levels = key;
    if (s.ty.sent !== undefined && s.ty.sent !== key) { s.ty.sent = key; s.cr.pixels(s.ty.tex, null, CAR.carPixels(lv)); }
    s._uni(s.ty.ty_p, 'u_warn', lv);
    const p = {}, t = {}; [0, 1, 2, 3].forEach((i) => { const q = l[i] || []; p['typ' + i] = q[0] || '--'; t['tyt' + i] = q[1] ? q[1] + (d.tempUnit || '').replace('\u00b0', '') : ''; }); if (s.G.tyu) t.tyu = d.tyreUnit || '';
    [p, t].forEach((q) => { let n = 0; Object.keys(q).forEach((k) => { if (s.said[k] !== q[k]) { s.said[k] = q[k]; n++; } }); if (n) s._sayAll(s.G[Object.keys(q)[0]]); });
}
module.exports = { build, draw, turn };
