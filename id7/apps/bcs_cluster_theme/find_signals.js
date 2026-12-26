// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* DEV: which signals of this car speak of belts, seats, the speed limit and the consumption of the moment: names read from the head unit's own catalogue of its interfaces, on a tap, to
 * be photographed. Reads one file, sends nothing, keeps nothing. */
const fs = require('fs');
const FILE = process.env.BCS_SOMEIP_DB || '/etc/oap/someip/someip-interfaces.json', MAX = 24 * 1048576;
/* what could tell that the car was unlocked, or that it wakes */
const WAKE = /terminal|klemme|ignition|zuend|unlock|central_?lock|zentralverr|door(state|status|open|contact|s?$)|tuer|wake|weck|power_?state|welcome|begruess|vehicle_?(state|condition|status)|condition_?vehicle|fahrzeugzustand|driver_?presen/i;
const WANT = /belt|buckle|gurt|occupan|occupied|sitzbeleg|seatbel|speed_?limit|traffic_?sign|sign_?recog|tempolimit|verkehrsz|(consumption|verbrauch).*(current|moment|instant|actual)|(current|moment|instant|actual).*(consumption|verbrauch)/i, NAME = /"([A-Za-z_][A-Za-z0-9_.]{2,120})"/g;

/* the catalogue's text -> ['Interface: name, name', ...] */
function find(text, want) {
    want = want || WANT;
    const by = new Map(); let iface = '?', m;
    NAME.lastIndex = 0;
    while ((m = NAME.exec(text))) {
        const n = m[1];
        if (/^(de|com)\.[a-z0-9]+\.[A-Za-z0-9_.]+$/.test(n)) iface = n.replace(/^de\.bmw\./, '');
        if (!want.test(n)) continue;
        if (!by.has(iface)) by.set(iface, new Set());
        if (n.indexOf('.') < 0) by.get(iface).add(n);
    }
    return Array.from(by).map((q) => q[0] + (q[1].size ? ': ' + Array.from(q[1]).join(', ') : ''));
}
/* belts and who sits: only those, and for the first of them the catalogue's own words after the name, which say what is in it */
const BELTS = /belt|buckle|gurt|occupan|occupied|sitzbeleg|insass|restraint|anschnall|passenger_?(detect|presen|seat_?st)/i, MORE = 5, WORDS = 210;
function findBelts(text) {
    const l = find(text, BELTS), m = new Set(); let q;
    NAME.lastIndex = 0;
    while ((q = NAME.exec(text)) && m.size < MORE) if (BELTS.test(q[1]) && /status|state|contact|info/i.test(q[1])) m.add(q[1] + ' = ' + text.substr(q.index + q[0].length, WORDS * 2).replace(/[\s"{}]+/g, ' ').slice(0, WORDS));
    return l.concat(Array.from(m));
}
const belts = (done) => run(done, null, findBelts);
function run(done, want, how) {
    fs.stat(FILE, (e, st) => {
        if (e) { done(['The list of signals cannot be read: ' + (e.code || e.message)]); return; }
        if (st.size > MAX) { done(['The list of signals is too big: ' + st.size]); return; }
        fs.readFile(FILE, 'utf8', (e2, t) => {
            if (e2) { done(['The list of signals cannot be read: ' + (e2.code || e2.message)]); return; }
            let l; try { l = how ? how(t) : find(t, want); } catch (x) { l = ['' + x]; }
            done(l.length ? l : ['No signal with a name like that']);
        });
    });
}
module.exports = { find, findBelts, belts, run, WAKE };
