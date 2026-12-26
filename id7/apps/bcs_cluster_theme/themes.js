// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster's themes, and what they share: M SPORT (msport.js; its head-up display APEX, hud_designs.js) and since 1.7.0 M ROAD (mroad.js), since 1.16.0 BLACK UNIT 01 (black_unit_01.js), POCKET RACER 1989 (pocket.js) and PINK RACER ANYA (anya.js), since 1.21.0 ID7 M (id7_m.js). The
 * designs of 1.4.0 to 1.6.4 were taken out at the owner's word; they are in the history (test/cluster-1.6.4); so were OVERDRIVE and BCS GIRL in 1.23.0 (test/cluster-1.21.0-id7-m). A theme added here
 * shows on the app's Theme page with arrows to look through them, and is not on the cluster until START is pressed on it.
 * BOTTOM: where our ground ends in the panel's 1920x720 pixels (the app's "Cover the bottom" moves it).
 */
const BOTTOM = { min: 632, max: 684, step: 4, def: 652 };
const HOT = '#ff2418';
/* every theme plays parked and driving (1.30.0). parked: one that would be for standing in P only, BMW's own back at once when that is not certain any more; none now */
const THEMES = { msport: { name: 'M SPORT' }, mroad: { name: 'M ROAD' }, black_unit_01: { name: 'BLACK UNIT 01' }, pocket_racer: { name: 'POCKET RACER 1989' },
    anya: { name: 'PINK RACER ANYA' }, id7_m: { name: 'ID7 M' } };        // (anya.js: its figure moves in P only, driving it is still)
const ORDER = ['msport', 'mroad', 'black_unit_01', 'pocket_racer', 'anya', 'id7_m'];
/* made, tested, but not to be chosen in the app; none now */
const HELD = [];
const rgb = (h) => [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) / 255 * 1000) / 1000);
/* the rev counter's end for a redline: whole thousands, at least 500 past it */
const revMax = (red) => Math.ceil((red + 500) / 1000) * 1000;

module.exports = { BOTTOM, HOT, THEMES, ORDER, HELD, rgb, revMax };
