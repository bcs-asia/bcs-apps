// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * The figure's controller for the theme "anya": the owner's src/controller.js (animation package, 2026-12-26), its numbers and its way unchanged; round it what brings
 * the car's values in (state()), the start to the lights, and since 1.22.0 the movement (next()): she breathes in a little quicker than out, the hair and the head follow. No signal
 * goes to the car.
 *   breath 0 to 1, a raised cosine whose phase never jumps, 3.0 s a breath at no revs to 2.1 s at the redline (1.32.0: a third quicker, make())   glow, energy 0 to 1   blink: not used, there is no eyelid layer
 */
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, smooth = (t) => t * t * (3 - 2 * t);
const STAGES = [{ at: 0, period: 4, glow: 0.15, energy: 0 }, { at: 0.14, period: 3.8, glow: 0.25, energy: 0.08 }, { at: 0.32, period: 3.5, glow: 0.40, energy: 0.20 }, { at: 0.50, period: 3.2, glow: 0.55, energy: 0.35 }, { at: 0.72, period: 3, glow: 0.75, energy: 0.55 }, { at: 1, period: 2.8, glow: 1, energy: 0.8 }];
function parameters(r) { r = clamp(r); let i = 0; while (i < 4 && r > STAGES[i + 1].at) i++; const a = STAGES[i], b = STAGES[i + 1], t = smooth(clamp((r - a.at) / (b.at - a.at))); return { period: mix(a.period, b.period, t), glow: mix(a.glow, b.glow, t), energy: mix(a.energy, b.energy, t) }; }
function gate(s) { return !!s && s.valid === true && s.fresh === true && s.gear === 'P' && Number.isFinite(s.speed) && s.speed === 0 && s.criticalWarning === false && Number.isFinite(s.rpm) && s.rpm >= 0 && Number.isFinite(s.redline) && s.redline > 0; }
class Controller {
    constructor() { this.phase = 0; this.r = 0; }
    update(s, dt) {
        if (!gate(s)) { this.phase = 0; this.r = 0; return { enabled: false, breath: 0, glow: 0, energy: 0 }; }
        dt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0; this.r = mix(this.r, clamp(s.rpm / s.redline), 1 - Math.exp(-dt / 0.25)); const p = parameters(this.r); this.phase = (this.phase + dt / p.period) % 1;
        return { enabled: true, breath: (1 - Math.cos(2 * Math.PI * this.phase)) / 2, glow: p.glow, energy: p.energy };
    }
}
/* the car's values (data.js now()) as the controller wants them. The speed is 0 when the car says the wheels stand (still) and that is fresh; or, d.welcome (model.js), it was just
 * unlocked and says P, its speed not said yet. Engine off: the car says no revs, that is 0. d.warning: true would hide her; no signal for BMW's warnings is known yet (data.js) */
function state(d, redline) {
    if (!d) return null;
    const stands = !d.moving && ((d.fresh !== false && (d.still === undefined ? d.speed === 0 : d.still === true)) || d.welcome === true);
    return { valid: true, fresh: d.fresh !== false || d.welcome === true, gear: d.gear, speed: stands ? 0 : NaN, criticalWarning: d.warning === true, rpm: d.rpm === null || d.rpm === undefined ? 0 : d.rpm, redline: redline };
}
/* since 1.31.0 (the owner's order) she moves whenever she is there: in any gear, standing or driving, while the speed is known and fresh and nothing warns */
const stays = (d) => !!d && d.fresh !== false && d.warning !== true && !!d.gear && Number.isFinite(d.speed === null || d.speed === '' ? NaN : Number(d.speed)) && !Number.isNaN(d.rpm);
const calm = (d) => gate(state(d, 7000)), r3 = (v) => Math.round(v * 1000) / 1000 || 0, ss = (a, b, t) => smooth(clamp((t - a) / (b - a)));
/* next(): { ease, jump, pulse: [breath, glow, energy], move: [the head's turn, the hair's wave, sine and cosine] } for this moment. start: seconds since the start began (0: none), the light comes
 * with her; it and the shutdown are drawn by stop.js and anya.js. ends: the shutdown plays: the speed may be gone already, the last values are kept (scene.js looks after P).
 * live: the movement begins small when the gauges are there, from the picture as it is, and never jumps */
const IN = 0.42, SWAY = 4.7, wave = (w) => (1 - Math.cos(2 * Math.PI * w)) / 2, bent = (w) => (w < IN ? w / IN / 2 : 0.5 + (w - IN) / (1 - IN) / 2);
/* ease: 0 to 1, how fast the revs fall (EASE of the redline a second: all), there within a moment, gone over FADE seconds: the fireflies behind her (anya.js AURA) */
const EASE = 0.22, LEAST = 0.05, FADE = 3.2;
/* the hop (1.32.0, the owner's word; 1.31.0: all of her at once, once): as long as the revs go up (from TAP of the redline a second on, all there at RISE) she hops, again and again, NEXT seconds
 * apart, hardly quicker the faster they rise (PACE; 1.35.0, the owner's word: not so often). Each time she goes down a little, springs up, lands and settles (PATH: seconds, how high). It runs through her from below: the hips first, then the upper body
 * as one, then the head, the hair last and longest (LATE, seconds). Between two she stands and breathes */
const TAP = 0.12, RISE = 0.60, PACE = [1, 1.12], NEXT = 1.15, LATE = [0, 0.05, 0.085, 0.15], FAR = [0.92, 1, 0.94, 1.08], QUICK = 1.35;      // (QUICK: her breath and sway, against the owner's first numbers)
const PATH = [[0, 0], [0.10, -0.20], [0.27, 1], [0.44, -0.15], [0.57, 0.09], [0.70, 0]], LONG = 0.70 + LATE[3], NONE = [0, 0, 0, 0];
const path = (t) => { if (t <= 0 || t >= 0.70) return 0; let i = 0; while (t > PATH[i + 1][0]) i++; const a = PATH[i], b = PATH[i + 1]; return mix(a[1], b[1], smooth((t - a[0]) / (b[0] - a[0]))); };
function make() {
    const c = new Controller(); let live = 0, t = 0, slow = null, ease = 0, hops = [], rest = NEXT;
    return {
        off() { c.update(null); live = t = ease = 0; hops = []; slow = null; },
        next(d, redline, dt, start, ends) {
            const own = state(d, redline), s = gate(own) ? own : ends || stays(d) ? { valid: true, fresh: true, gear: 'P', speed: 0, criticalWarning: false, rpm: ends || !d.rpm ? 0 : Math.max(0, d.rpm), redline: redline } : own, o = c.update(s, dt), k = start > 0 ? ss(1.5, 2.4, start) : 1;
            dt = clamp(dt, 0, 0.1);
            if (!o.enabled) { live = t = ease = 0; hops = []; slow = null; return { pulse: [0, 0, 0], move: [0, 0, 0], ease: 0, jump: NONE }; }
            const r = s.rpm / redline, was = slow === null ? r : slow; slow = mix(was, r, 1 - Math.exp(-dt / 0.15));
            const fall = dt > 0 && !start && !ends ? (was - slow) / dt : 0, to = smooth(clamp((fall - LEAST) / (EASE - LEAST))); ease = to > ease ? mix(ease, to, 1 - Math.exp(-dt / 0.10)) : Math.max(to, ease - dt / FADE);
            const up = dt > 0 && !start && !ends ? (slow - was) / dt : 0; const f = clamp((up - TAP) / (RISE - TAP)), last = hops[hops.length - 1]; rest += dt;
            if (up > TAP) { const w = mix(0.75, 1.12, f); if (last && last.t < 0.2) { last.want = Math.max(last.want, w); last.pace = Math.max(last.pace, mix(PACE[0], PACE[1], f)); } else if (rest >= NEXT) { rest = 0; hops.push({ t: 0, high: 0, want: w, pace: mix(PACE[0], PACE[1], f) }); } }
            if (hops.length) { hops.forEach((h) => { h.t += dt * h.pace; h.high = mix(h.high, h.want, 1 - Math.exp(-dt / 0.04)); }); hops = hops.filter((h) => h.t < LONG); }
            if (start > 0 && start < 2.4) { live = 0; c.phase = 0; } else live = clamp(live + dt / 1.6); t = (t + dt * QUICK / SWAY) % 1; if (live > 0) c.phase = (c.phase + dt * (QUICK - 1) / parameters(c.r).period) % 1;
            const l = smooth(live), late = wave(bent((c.phase + 0.90) % 1));
            return { pulse: [r3(wave(bent(c.phase)) * l), r3(o.glow * k), r3(o.energy * k)], move: [r3((late - 0.35) * l), r3(Math.sin(2 * Math.PI * t) * l), r3(Math.cos(2 * Math.PI * t) * l)], ease: r3(ease), jump: hops.length ? LATE.map((q, i) => r3(clamp(hops.reduce((v, h) => v + path(h.t - q) * h.high, 0) * FAR[i], -0.35, 1.1))) : NONE };
        },
    };
}
module.exports = { STAGES, parameters, gate, Controller, state, calm, stays, make, path, LATE };
