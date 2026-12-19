// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's themes: BCS's own designs (APEX, LINEAR and TRACK from cluster-theme/design; SPORT is new). No BMW
 * artwork, logo, font or screen in them. All in the panel's pixels, 1920x720.
 *
 * One layout for all: the left page (the BC button), the gear and the speed in the middle, the car's values at the
 * right. Each theme has its own rev counter, colours and middle. Nothing is drawn below BOTTOM: BMW's own bar (time,
 * range, mode, messages) stays there, and BMW's warning lamps are drawn over this panel by the cluster itself.
 */
const PANEL = { w: 1920, h: 720 };
const BOTTOM = 612, FADE = 22;      // solid to BOTTOM, gone FADE px lower
const LEFT = { x: 96, y: 168, w: 560, h: 404 };
const RIGHT = { x: 1264, y: 168, w: 560, h: 404 };
const CX = 960;

const rgb = (h) => [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) / 255 * 1000) / 1000);
const BCS = { sky: '#4fb4ea', blue: '#136bad', navy: '#044375', red: '#d54527' };

/* tach: kind 0 wings, 1 ring, 2 bar, 3 ramp; rect: where it draws. numbers: the rev counter's figures [x, y] for a
 * fraction 0-1. gear, speed, unit, rev: [x, y, w, h, align]; plate: the gear's plate (0 none, 1 notched, 2 slanted) */
const THEMES = {
    sport: {
        name: 'SPORT', text: 'Twin rev wings that close in on the middle',
        bg: '#04070c', glow: '#0c2c48', low: BCS.blue, high: '#eef4f8', hot: BCS.red, accent: BCS.sky, dim: '#93a3b3',
        tach: 0, rect: { x: 240, y: 28, w: 1440, h: 124 }, numbers: null,
        plate: 1, plateRect: { x: 860, y: 150, w: 200, h: 176 },
        gear: [860, 179, 200, 118, 'center'], speed: [710, 340, 500, 176, 'center'], unit: [860, 520, 200, 38, 'center'], rev: [860, 62, 200, 56, 'center'],
    },
    apex: {
        name: 'APEX', text: 'Round rev counter around the gear and speed',
        bg: '#05070a', glow: '#101c2a', low: BCS.sky, high: BCS.sky, hot: '#e1251b', accent: BCS.sky, dim: '#8fa0b3',
        tach: 1, rect: { x: 684, y: 40, w: 552, h: 552 },
        numbers: (f) => { const a = (135 + 270 * f) * Math.PI / 180; return [CX + 200 * Math.cos(a), 316 + 200 * Math.sin(a)]; },
        plate: 0, plateRect: { x: 860, y: 150, w: 200, h: 176 },
        gear: [830, 162, 260, 140, 'center'], speed: [800, 318, 320, 106, 'center'], unit: [860, 428, 200, 30, 'center'], rev: [860, 482, 200, 42, 'center'],
    },
    linear: {
        name: 'LINEAR', text: 'Full-width rev bar, speed and gear side by side',
        bg: '#05070b', glow: '#0d1722', low: BCS.sky, high: '#2f6fd8', hot: '#e1251b', accent: BCS.sky, dim: '#8fa0b3',
        tach: 2, rect: { x: 96, y: 22, w: 1728, h: 56 }, numbers: (f) => [96 + 1728 * f, 94],
        plate: 0, plateRect: { x: 1046, y: 250, w: 192, h: 168 },
        gear: [1042, 276, 200, 116, 'center'], speed: [690, 261, 336, 146, 'right'], unit: [826, 436, 200, 38, 'right'], rev: [1042, 436, 200, 38, 'center'],
    },
    track: {
        name: 'TRACK', text: 'Rising rev ramp, the gear plate goes red at the shift point',
        bg: '#060607', glow: '#1d0e0d', low: '#edeff2', high: BCS.sky, hot: '#e1251b', accent: '#e1251b', dim: '#949ca8',
        tach: 3, rect: { x: 96, y: 10, w: 1728, h: 72 }, numbers: (f) => [96 + 1728 * f, 97],
        plate: 2, plateRect: { x: 1034, y: 246, w: 212, h: 176 },
        gear: [1050, 288, 180, 92, 'center'], speed: [690, 261, 336, 146, 'right'], unit: [826, 436, 200, 38, 'right'], rev: [1040, 436, 200, 38, 'center'],
    },
};
const ORDER = ['sport', 'apex', 'linear', 'track'];

/* the rev counter's end for a redline: whole thousands, at least 500 past it */
const revMax = (red) => Math.ceil((red + 500) / 1000) * 1000;

module.exports = { PANEL, BOTTOM, FADE, LEFT, RIGHT, CX, THEMES, ORDER, rgb, revMax };
