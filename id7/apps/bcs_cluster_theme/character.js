// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * A theme's figure (PINK RACER ANYA's): a still picture from character.json (what is where) and an ETC2 texture, both in a module the app carries, made by
 * tools/character/pack_character.py. On the cluster all of it is ONE mesh layer of ONE part. Its colours are never changed. It moves by the breath above
 * the line "from" to "to"; or, with a "net" (1.27.0), by five weights at each point of a net over its canvas: breath (up, aside), hair (a slow wave, later further out) and a slight turn of the
 * head. Breath, the light of layers with "light" and the movement come from the theme (s.V.pulse: breath, glow, energy, each 0 to 1; s.V.move: the head's turn, the hair's wave as sine and
 * cosine, -1 to 1).
 * A file that is not right is not used, with the reason in the log: never half a figure.
 * (The engine for figures of moving layers, 1.15.0 to 1.21.0, went with the themes that used it: test/cluster-1.21.0-id7-m.)
 */
const zlib = require('zlib');
const STAGES = 6, FPS = 30;
const LIMIT = { layers: 20, bones: 8, vertices: 4096, grid: 24, side: 2048, bytes: 2 * 1024 * 1024 };
const FORMAT = 'bcs-character', VERSION = 1;

/* ---------- the file: checked, every default filled in ---------- */
const num = (v, d, a, b, what) => { if (v === undefined) v = d; if (typeof v !== 'number' || !isFinite(v) || v < a || v > b) throw new Error(what + ': a number from ' + a + ' to ' + b); return v; };
const list = (v, n, what) => { if (!Array.isArray(v) || v.length !== n) throw new Error(what + ': ' + n + ' numbers'); return v; };
const pair = (v, d, what) => list(v === undefined ? d : v, 2, what).map((x, i) => num(x, 0, -8192, 8192, what + '[' + i + ']'));
const cycles = (v, d, what) => { const n = num(v, d, 0, 240, what); if (Math.abs(n - Math.round(n)) > 1e-6) throw new Error(what + ': whole times a minute'); return Math.round(n); };
const name = (v, what) => { if (typeof v !== 'string' || !/^[a-z0-9_]{1,32}$/.test(v)) throw new Error(what + ': a name of a-z, 0-9, _'); return v; };
/* a pose: { move: [x, y] canvas pixels, turn: degrees clockwise, size: 1 } */
const pose = (p, what) => { p = p || {}; const m = pair(p.move, [0, 0], what + '.move'); return [m[0], m[1], num(p.turn, 0, -180, 180, what + '.turn') * Math.PI / 180, num(p.size, 1, 0.1, 3, what + '.size')]; };

function check(j) {
    if (!j || j.format !== FORMAT || j.version !== VERSION) throw new Error('format: "' + FORMAT + '", version ' + VERSION);
    const r = j.rights || {}; if (![r.owner, r.licence].every((x) => typeof x === 'string' && x.trim().length > 2)) throw new Error('rights: owner and licence must be filled in');
    const o = { name: String(j.name || 'character').slice(0, 40), rights: { owner: r.owner, licence: r.licence } };
    const cv = j.canvas || {}; o.canvas = [num(cv.w, 1768, 64, 4096, 'canvas.w'), num(cv.h, 1352, 64, 4096, 'canvas.h')];
    const at = list(j.place || [547, 11, 884, 676], 4, 'place'); o.place = [num(at[0], 0, 400, 1500, 'place x'), num(at[1], 0, 0, 640, 'place y'), num(at[2], 0, 32, 960, 'place w'), num(at[3], 0, 32, 720, 'place h')];
    if (o.place[0] + o.place[2] > 1500 || o.place[1] + o.place[3] > 690) throw new Error('place: x 400 to 1500, y 0 to 690 of the 1920x720 picture');
    const a = j.atlas || {}; o.atlas = { w: num(a.w, 0, 4, LIMIT.side, 'atlas.w'), h: num(a.h, 0, 4, LIMIT.side, 'atlas.h') };
    if (o.atlas.w % 4 || o.atlas.h % 4 || o.atlas.w * o.atlas.h > LIMIT.bytes) throw new Error('atlas: sides of whole fours, ' + LIMIT.bytes + ' pixels at most');
    if (!Array.isArray(j.bones) || !j.bones.length || j.bones.length > LIMIT.bones) throw new Error('bones: 1 to ' + LIMIT.bones);
    const bone = {}; o.bones = j.bones.map((b, i) => {
        const w = 'bones[' + i + ']', n = name(b.name, w + '.name'); if (n in bone) throw new Error(w + ': the name ' + n + ' twice'); let up = -1;
        if (b.parent !== undefined && b.parent !== null) { if (!(b.parent in bone)) throw new Error(w + '.parent: a bone above it in the list'); up = bone[b.parent]; }
        bone[n] = i; const id = b.idle || {}, ps = b.poses || []; if (!Array.isArray(ps) || (ps.length && ps.length !== STAGES)) throw new Error(w + '.poses: ' + STAGES + ', one a stage');
        return { name: n, up: up, anchor: pair(b.anchor, null, w + '.anchor'), idle: [num(id.turn, 0, -30, 30, w + '.idle.turn') * Math.PI / 180, num(id.lift, 0, -80, 80, w + '.idle.lift'), cycles(id.cycles, 15, w + '.idle.cycles'), num(id.phase, 0, 0, 1, w + '.idle.phase')],
            poses: new Array(STAGES).fill(0).map((_, k) => pose(ps[k], w + '.poses[' + k + ']')), leave: pose(b.leave, w + '.leave') };
    });
    if (!Array.isArray(j.layers) || !j.layers.length || j.layers.length > LIMIT.layers) throw new Error('layers: 1 to ' + LIMIT.layers);
    const seen = {}; let points = 0;
    o.layers = j.layers.map((l, i) => {
        const w = 'layers[' + i + ']', n = name(l.name, w + '.name'); if (n in seen) throw new Error(w + ': the name ' + n + ' twice'); seen[n] = 1;
        const b = list(l.box, 4, w + '.box').map((x) => num(x, 0, -512, 4608, w + '.box')), u = list(l.atlas, 4, w + '.atlas').map((x) => num(x, 0, 0, LIMIT.side, w + '.atlas'));
        if (!(b[2] > 0 && b[3] > 0 && u[2] > 0 && u[3] > 0) || u[0] + u[2] > o.atlas.w || u[1] + u[3] > o.atlas.h) throw new Error(w + ': its box, or its place in the atlas');
        if (!(l.bone in bone)) throw new Error(w + '.bone: no such bone');
        const g = list(l.mesh || [2, 2], 2, w + '.mesh').map((x) => { const q = num(x, 1, 1, LIMIT.grid, w + '.mesh'); if (q % 1) throw new Error(w + '.mesh: whole numbers'); return q; }); points += (g[0] + 1) * (g[1] + 1);
        const axis = (q, what) => (q ? { from: pair(q.from, null, what + '.from'), to: pair(q.to, null, what + '.to') } : null);
        const sw = l.sway, bl = l.blink, show = l.show === undefined ? new Array(STAGES).fill(1) : list(l.show, STAGES, w + '.show').map((x) => num(x, 0, 0, 1, w + '.show'));
        const out = { name: n, bone: bone[l.bone], box: b, uv: u, mesh: g, show: show, soft: axis(l.soft, w + '.soft'), breath: null, sway: null, wave: [0, 0, 0, 0], more: [0, 0], glow: num(l.glow, 0, 0, 1, w + '.glow'), blink: 0, lid: 0, light: l.light ? 1 : 0 };
        if (l.breath) out.breath = Object.assign(axis(l.breath, w + '.breath'), { by: pair(l.breath.by, [0, -6], w + '.breath.by') });
        if (sw) { const by = pair(sw.by, [20, 6], w + '.sway.by'); out.sway = axis(sw, w + '.sway'); out.wave = [by[0], by[1], cycles(sw.cycles, 15, w + '.sway.cycles'), num(sw.phase, 0, 0, 1, w + '.sway.phase')]; out.more = [num(sw.revs, 1, 0, 6, w + '.sway.revs'), num(sw.lag, 0.35, 0, 2, w + '.sway.lag')]; }
        if (bl) { if (bl.is === 'open') { out.blink = 1; out.lid = num(bl.lid, 0, -512, 4608, w + '.blink.lid'); } else if (bl.is === 'closed') out.blink = 2; else throw new Error(w + '.blink.is: "open" or "closed"'); }
        return out;
    });
    if (points > LIMIT.vertices) throw new Error('meshes: ' + points + ' points, ' + LIMIT.vertices + ' at most');
    const b = j.breath || {}, k = j.blink || {}; o.breath = cycles(b.cycles, 15, 'breath.cycles'); o.blinks = Math.max(1, cycles(k.cycles, 12, 'blink.cycles')); o.shut = num(k.seconds, 0.16, 0.08, 0.6, 'blink.seconds');
    const gl = j.glow || {}; o.glow = list(gl.colour || [0.969, 0.294, 0.580], 3, 'glow.colour').map((x) => num(x, 0, 0, 1, 'glow.colour'));
    if (j.still !== true || (o.bones.some((q) => q.idle[0] || q.idle[1] || q.poses.concat([q.leave]).some((p) => p[0] || p[1] || p[2] || p[3] !== 1)) || o.layers.some((l) => l.sway || l.blink || l.soft || l.show.some((v) => v !== 1)))) throw new Error('still: only breath and light');
    if (j.net) {
        const t = j.net, w = 'net', m = list(t.mesh, 2, w + '.mesh').map((x) => num(x, 1, 1, LIMIT.grid, w + '.mesh')), n = (m[0] + 1) * (m[1] + 1);
        o.net = { mesh: m, breath: pair(t.breath, [0, 0], w + '.breath'), sway: pair(t.sway, [0, 0], w + '.sway'), lift: num(t.lift, 0, 0, 40, w + '.lift'), neck: pair(t.neck, null, w + '.neck'), turn: num(t.turn, 0, 0, 5, w + '.turn') * Math.PI / 180 };
        ['rise', 'side', 'hair', 'lag', 'head'].forEach((k) => { o.net[k] = list(t[k], n, w + '.' + k).map((x) => num(x, 0, -4000, 4000, w + '.' + k) / 1000); });
        if (o.net.rise.some((x) => x < 0 || x > 1) || o.net.breath[1] > 16 || o.net.sway.some((x) => Math.abs(x) > 24)) throw new Error('net: too much movement');
    }
    o.points = points; return o;
}

/* own: the module's name; null, and why in the log, if it is not right */
function load(log, own) {
    try { const s = require(own), c = check(s.json); c.px = zlib.inflateSync(Buffer.from(s.px, 'base64')); if (c.px.length !== c.atlas.w * c.atlas.h) throw new Error('its texture: ' + c.atlas.w * c.atlas.h + ' bytes expected'); return c; } catch (e) { log.warn('the theme\'s figure: ' + (e && e.message || e)); return null; }
}

/* ---------- the points ---------- */
const ss = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/* 0 at from, 1 at to, along the line between them */
const along = (q, x, y) => { const dx = q.to[0] - q.from[0], dy = q.to[1] - q.from[1]; return ((x - q.from[0]) * dx + (y - q.from[1]) * dy) / Math.max(dx * dx + dy * dy, 1e-6); };
/* positions: canvas pixels, z the breath; normals: layer, how far over the lid's line, how far along the sway; colors: the sway's weight, the breath's x and y (0.5: none), the bone's share */
/* a net's weight k at canvas x, y */
const knot = (c, k, x, y) => { const n = c.net, gx = n.mesh[0], u = Math.max(0, Math.min(1, x / c.canvas[0])) * gx, v = Math.max(0, Math.min(1, y / c.canvas[1])) * n.mesh[1], i = Math.min(gx - 1, Math.floor(u)), j = Math.min(n.mesh[1] - 1, Math.floor(v)), a = n[k], p = j * (gx + 1) + i, q = p + gx + 1, f = u - i, g = v - j; return (a[p] * (1 - f) + a[p + 1] * f) * (1 - g) + (a[q] * (1 - f) + a[q + 1] * f) * g; };
function geometry(c) {
    const p = [], n = [], t = [], k = [], ix = [], e = 0.5;
    c.layers.forEach((l, i) => {
        const at = p.length / 3, gx = l.mesh[0], gy = l.mesh[1];
        for (let y = 0; y <= gy; y++) for (let x = 0; x <= gx; x++) {
            const u = x / gx, v = y / gy, X = l.box[0] + l.box[2] * u, Y = l.box[1] + l.box[3] * v, s = l.sway ? Math.max(0, along(l.sway, X, Y)) : 0, b = l.breath ? ss(along(l.breath, X, Y)) : 0;
            if (c.net) {        // (normals: -, light, the wave's lag; colors: hair, breath aside and up, head)
                const w = (k) => knot(c, k, X, Y); p.push(X, Y, 0); n.push(i, l.light, w('lag')); t.push((l.uv[0] + e + (l.uv[2] - 2 * e) * u) / c.atlas.w, (l.uv[1] + e + (l.uv[3] - 2 * e) * v) / c.atlas.h);
                k.push(w('hair'), w('side') * c.net.breath[0], -w('rise') * c.net.breath[1], w('head')); continue;
            }
            p.push(X, Y, 0); n.push(i, l.blink === 1 ? Y - l.lid : l.light, Math.min(s, 1.5)); t.push((l.uv[0] + e + (l.uv[2] - 2 * e) * u) / c.atlas.w, (l.uv[1] + e + (l.uv[3] - 2 * e) * v) / c.atlas.h);
            k.push(Math.pow(Math.min(s, 1.5), 1.6), l.breath ? l.breath.by[0] * b : 0, l.breath ? l.breath.by[1] * b : 0, l.soft ? ss(along(l.soft, X, Y)) : 1);
        }
        for (let y = 0; y < gy; y++) for (let x = 0; x < gx; x++) { const a = at + y * (gx + 1) + x, d = a + gx + 1; ix.push(a, d, a + 1, a + 1, d, d + 1); }
    });
    return { positions: p, normals: n, texcoords: t, colors: k, indices: ix };
}

/* ---------- the shaders ---------- */
/* a still picture: the breath lifts it, more the higher, all of it alike above the axis; layers of light are added to it, nothing else touches its colours */
const JUMP = 22;        // how high a hop is (u_jump 1), in the canvas's pixels: 14 of the panel's picture. u_jump: the hips, the upper body, the head, the hair
const VS = (c) => `precision highp float;
attribute vec3 a_position;
attribute vec3 a_normal;
attribute vec2 a_texcoord;
attribute vec4 a_color;
uniform mat4 u_mvp;
uniform vec4 u_view;
uniform vec3 u_pulse;
varying vec2 v_t;
varying float v_l;
varying float v_y;
${c.net ? 'uniform vec3 u_move;\nuniform vec4 u_jump;\n' : ''}void main() {
    vec2 p = a_position.xy; ${c.net ? `float g = a_normal.z, s = sin(g), k = cos(g);
    p += a_color.x * vec2(${c.net.sway[0].toFixed(2)} * (u_move.y * k - u_move.z * s), ${c.net.sway[1].toFixed(2)} * (u_move.z * k + u_move.y * s) - ${c.net.lift.toFixed(2)} * u_pulse.y);
    float a = ${c.net.turn.toFixed(5)} * u_move.x; vec2 q = a_position.xy - vec2(${c.net.neck.map((v) => v.toFixed(1))}); p += a_color.w * vec2(-q.y * a, q.x * a);
    float w = a_position.x / u_view.z, y = a_position.y / u_view.w, up = mix(u_jump.y, u_jump.x, smoothstep(0.66, 0.96, y)); up = mix(mix(up, u_jump.z, a_color.w), u_jump.w, a_color.x);
    p.y -= ${JUMP.toFixed(2)} * up * (1.0 - smoothstep(0.86, 0.96, y) * max(1.0 - smoothstep(0.05, 0.20, w), smoothstep(0.72, 0.84, w)));        // (all of her; but at the frame's slanted corners she is cut along it: there she stays)
    ` : ''}p += a_color.yz * u_pulse.x; v_y = a_position.y / u_view.w; v_t = a_texcoord; v_l = a_normal.y > 0.5 ? u_pulse.y : -1.0;
    gl_Position = u_mvp * vec4(p.x - u_view.z * 0.5 + u_view.x, u_view.w * 0.5 - p.y + u_view.y, 0.0, 1.0);
}`, FS = `precision highp float;
uniform sampler2D u_tex;
uniform float u_live;
uniform float u_rev;
uniform float u_page;
uniform float u_end;
varying vec2 v_t;
varying float v_l;
varying float v_y;
void main() {
    float k = u_page * u_live * u_rev; k *= 1.0 - smoothstep(0.1, 1.0, u_end) * smoothstep(0.80, 0.99, v_y);        // (the frame she stands behind goes: her lower edge is soft then)
    if (k <= 0.003) { gl_FragColor = vec4(0.0); return; }
    vec4 c = texture2D(u_tex, v_t); if (v_l < 0.0) gl_FragColor = vec4(c.rgb * c.a, c.a) * k; else gl_FragColor = vec4(c.rgb * c.a * v_l * k, 0.0);
}`;
/* ---------- on the cluster: its layer is named "character" ---------- */
class Character {
    /* s: the scene; c: load()'s; r: its rect on the panel (parts.js stand()); page: the page it is on */
    constructor(s, c, r, z, page) {
        const cr = s.cr; this.asset = cr.asset({ target: 'panel', format: 'etc2rgba', w: c.atlas.w, h: c.atlas.h, sampling: 'bilinear' }); s.later(page, this.asset, () => c.px);
        this.ref = cr.mesh({ target: 'panel', klass: 'overlay', z: z, x: r.x, y: r.y, w: r.w, h: r.h, visible: 0, projection: 'ortho', ortho_h: r.view[1], near: 0.1, far: 10, cz: 5 });
        cr.part(this.ref, 1, { vs: VS(c), fs: FS, depth: 0, cull: 'none', blend: 'premultiplied' }); cr.uniform(this.ref, 'u_view', [r.view[2], r.view[3], c.canvas[0], c.canvas[1]], { part: 1 });
        cr.geometry(this.ref, 1, geometry(c)); cr.bind(this.ref, 'u_tex', this.asset, 1); [['u_live', 'live'], ['u_rev', 'chr'], ['u_page', 'page'], ['u_end', 'end'], ['u_pulse', 'pulse']].concat(c.net ? [['u_move', 'move'], ['u_jump', 'jump']] : []).forEach((q) => cr.link(this.ref, q[0], s.V[q[1]].ref, 1));
        s.L.character = { ref: this.ref, page: page };
    }
}
module.exports = { FPS, LIMIT, check, load, geometry, VS, FS, Character };
