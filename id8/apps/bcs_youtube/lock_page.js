// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* BCS TUBE's page while it is locked (store_lock.js): the BCS mark (ten taps: bcs_lock.js), a padlock and why. Drawn from shapes and
 * text alone, no picture to load. What may still go to the service meanwhile: allowed(). The same file for iDrive 7 and 8. */
const AMBER = '#ffb020';

function draw(cv, o) {
    const mid = o.mid, y = o.top + 26, h = 56, k = h / 127, x = Math.round(mid - 252 * k);
    ['#136bad', '#044375', '#d54527'].forEach((c, i) => {
        const X = (v) => x + Math.round((v + 56 * i) * k);
        cv.quad([[X(84), y], [X(136), y], [X(52), y + h], [X(0), y + h]], c);
    });
    cv.text('BCS', x + Math.round(270 * k), y + h - 8, 60, '#ffffff', { literal: true, font: 'bold' });
    cv.target(x - 24, y - 20, Math.round(504 * k) + 48, h + 40, o.tap, 'lock:logo', 12);
    const cy = o.top + 196;
    cv.arc(mid, cy - 30, 34, 46, -90, 90, AMBER);
    cv.roundRect(mid - 62, cy - 30, 124, 96, 16, AMBER);
    cv.circle(mid, cy + 12, 12, o.bg);
    cv.text(o.text[0], mid, cy + 126, 38, '#ffffff', { literal: true, font: 'bold', align: 'center' });
    cv.text(o.text[1], mid, cy + 172, 26, '#aaaaaa', { literal: true, align: 'center' });
}

/* Locked: only what keeps the connection, and what stops things. */
function allowed(m) {
    return ['hello', 'status', 'auth_status', 'stop'].indexOf(m.cmd) >= 0 || (m.cmd === 'video' && !m.on) || (m.cmd === 'remote' && m.on === false) ||
        (m.cmd === 'auto_download' && !m.max);
}

module.exports = { draw, allowed };
