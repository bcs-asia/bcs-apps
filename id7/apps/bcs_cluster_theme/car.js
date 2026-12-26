// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The car from above, for both M themes (1.12.0; up to 1.11.1 a still picture in M Sport's art): small at the foot, and there it stays: what is
 * open is red on it, with "Door Opened" on the four blue tiles, in place of the driving mode's name while it lasts (1.13.0; 1.12.1 had it left of the car, where BMW's
 * airbag lamp lights).
 * BCS's own drawing, its front to the left, so its right side is up. One shader for both.
 *   u_door  front right, front left, rear right, rear left: 1 open
 *   u_lid   bonnet, boot: 1 open
 *   u_belt  the seats, in the doors' order: -1 not known (an outline), 0 nobody, 1 belt fastened (green), 2 not fastened (red)
 * Doors: de.bmw.body.DoorsWindowsRoofMirrors CentralLockingSystemAndPanelStatus, as read by the public Ambient config and Cockpit apps. Belts:
 * CDS2 statusBeltContacts2 and statusSeatOccupancy (data.js beltsOf): never a colour that the car did not say in a word without doubt.
 * BMW's red belt lamp stays, whatever this says.
 */
const S = require('./shaders');
const FS = S.HEAD.replace('return sat(0.5 - d);', 'return sat(0.5 - d * u_px);').replace('uniform vec4 u_rect;', 'uniform vec4 u_rect;\nuniform float u_px;') + `uniform vec4 u_door;
uniform vec2 u_lid;
uniform vec4 u_belt;
void ov(inout vec3 c, inout float a, vec3 k, float m) { m = sat(m); c = mix(c, k, m); a = max(a, m); }
float rb(vec2 p, vec2 c, vec2 h, float r) { p = abs(p - c) - h + r; return length(max(p, 0.0)) + min(max(p.x, p.y), 0.0) - r; }
float seg(vec2 p, vec2 a, vec2 b) { p -= a; b -= a; return length(p - b * sat(dot(p, b) / dot(b, b))); }
void main() {
    if (u_rev <= 0.0) { gl_FragColor = vec4(0.0); return; }
    vec2 w = (v_uv - 0.5) * u_rect.zw, p = w / u_px; vec3 c = vec3(0.0); float a = 0.0;
    vec2 m = vec2(p.x, abs(p.y)); float up = step(p.y, 0.0);
    vec3 red = vec3(0.98, 0.06, 0.10);
    float mir = max(abs(m.x + 21.0 - (m.y - 26.0) * 0.5) - 3.2, abs(m.y - 26.5) - 3.0), pinch = 2.6 * exp(-pow((p.x + 68.0) / 15.0, 2.0)) + 1.8 * exp(-pow((p.x - 70.0) / 12.0, 2.0));
    float d = rb(m, vec2(0.5, -pinch), vec2(69.5, 25.0), 19.0);
    ov(c, a, vec3(0.72, 0.74, 0.78), aa(mir));
    ov(c, a, mix(vec3(0.66, 0.68, 0.72), vec3(0.34, 0.36, 0.40), sat((m.y - 2.0) / 24.0)) * (0.86 + 0.14 * sat((p.x + 64.0) / 40.0)), aa(d));
    ov(c, a, vec3(0.90, 0.92, 0.95), aa(abs(d + 1.1) - 0.8));
    ov(c, a, vec3(0.88, 0.90, 0.93), aa(seg(m, vec2(-61.0, 13.0), vec2(-35.0, 18.5)) - 0.5) * 0.8);
    ov(c, a, red, aa(rb(m, vec2(-50.0, 0.0), vec2(13.5, 17.5), 6.0)) * u_lid.x);
    float cab = rb(m, vec2(6.5, 0.0), vec2(43.5, 21.5), 13.0);
    ov(c, a, vec3(0.05, 0.06, 0.08), aa(cab)); ov(c, a, vec3(0.80, 0.83, 0.87), aa(abs(cab) - 0.6) * 0.75);
    ov(c, a, red, aa(rb(m, vec2(60.0, 0.0), vec2(6.0, 17.0), 4.0)) * u_lid.y);
    float in_ = rb(m, vec2(7.0, 0.0), vec2(27.0, 18.5), 5.0);
    ov(c, a, vec3(0.16, 0.17, 0.20), aa(in_)); ov(c, a, vec3(0.46, 0.49, 0.54), aa(abs(in_) - 0.5));
    float front = step(p.x, 6.5), belt = mix(mix(u_belt.w, u_belt.z, up), mix(u_belt.y, u_belt.x, up), front);
    float st = rb(vec2(abs(p.x - 6.5), m.y), vec2(9.9, 9.3), vec2(7.6, 6.8), 2.2);
    vec3 k = belt > 1.5 ? red : belt > 0.5 ? vec3(0.10, 0.80, 0.34) : vec3(0.30, 0.32, 0.36);
    ov(c, a, k, aa(st)); ov(c, a, vec3(0.86, 0.88, 0.92), aa(abs(st + 0.7) - 0.65));
    // the doors, hinged at their front: an open one stands out from the body, thick enough to be seen at this size
    float f = step(p.x, 9.0), open = mix(mix(u_door.w, u_door.z, up), mix(u_door.y, u_door.x, up), f), hx = mix(8.5, -18.0, f);
    float gap = max(abs(p.x - hx - 11.5) - 11.0, abs(m.y - 22.5) - 3.4), leaf = seg(m, vec2(hx + 1.0, 25.5), vec2(hx + 17.0, 34.2)) - 3.8;
    ov(c, a, vec3(0.02, 0.03, 0.05), aa(gap) * open); ov(c, a, red, aa(leaf) * open);
    out4(c, a * smoothstep(0.6, 1.0, u_rev));
}`;
const NONE = [0, 0, 0, 0], ASK = [-1, -1, -1, -1];
/* foot: { cx, cy, k } on the panel */
function build(s, fx, foot) {
    const w = Math.round(150 * foot.k / 2) * 2, h = Math.round(76 * foot.k / 2) * 2;
    fx('car', { x: Math.round(foot.cx - w / 2), y: Math.round(foot.cy - h / 2), w: w, h: h }, 7, FS, { u_px: foot.k, u_door: NONE, u_lid: [0, 0], u_belt: ASK });
}
const NAMES = ['FRONT RIGHT DOOR', 'FRONT LEFT DOOR', 'REAR RIGHT DOOR', 'REAR LEFT DOOR', 'BONNET', 'BOOT'];
/* d.doors: [fr, fl, rr, rl, bonnet, boot] 0 or 1, null: the car does not say; d.belts as u_belt, or null. Returns what to write: '' when all is shut */
function draw(s, d) {
    if (!s.L.car) return '';
    const o = d.doors || [0, 0, 0, 0, 0, 0], n = o.reduce((a, b) => a + b, 0), belts = d.belts || ASK;
    s._uni('car', 'u_door', o.slice(0, 4)); s._uni('car', 'u_lid', o.slice(4)); s._uni('car', 'u_belt', belts);
    return n ? (o[0] + o[1] + o[2] + o[3] ? 'Door' : o[4] ? 'Bonnet' : 'Boot') + ' Opened' : '';
}
module.exports = { FS, build, draw, NAMES };
