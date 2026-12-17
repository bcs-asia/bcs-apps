// BCS NAV 1.4.0: full size's speed, driving mode and gear (vitals.js) against a fake renderer client
'use strict';
const assert = require('assert');
const { Vitals, loadFont } = require('../vitals.js');
const f = loadFont();
assert.ok(f.glyphs.size >= 25, 'the font: its glyphs');
assert.ok(f.measure('188', 80).width <= 250 && f.measure('ECO PRO', 34).width <= 240 && f.measure('km/h', 34).width <= 110, 'the longest strings fit their rects');
const ops = [];
let next = 1;
const cr = {
    font: (o) => { ops.push({ op: 'font', o: o }); return next++; },
    image: (o) => { ops.push({ op: 'image', o: o }); return next++; },
    pixels: () => true,
    text: (o) => { ops.push({ op: 'text', o: o }); return next++; },
    setText: (ref, t) => { ops.push({ op: 'setText', ref: ref, t: t }); return true; },
    textStyle: () => true,
    set: (ref, o) => { ops.push({ op: 'set', ref: ref, o: o }); },
    drop: () => {},
};
const v = new Vitals(cr, () => {});
v.draw(true, 1000);
assert.ok(!ops.length, 'no values yet: nothing made');
v.take({ kmh: 52.4, gear: 'D', mode: 'COMFORT' }, 1000);
v.draw(true, 1000);
assert.strictEqual(ops.filter((o) => o.op === 'font').length, 1, 'one font atlas');
assert.strictEqual(ops.filter((o) => o.op === 'text').length, 4, 'four text layers');
assert.ok(ops.some((o) => o.op === 'setText' && o.t === '52') && ops.some((o) => o.op === 'setText' && o.t === 'COMFORT') && ops.some((o) => o.op === 'setText' && o.t === 'D'), 'the values');
assert.ok(ops.filter((o) => o.op === 'set' && o.o.visible === 1).length === 8, 'all eight shown');
ops.length = 0;
v.draw(true, 7000);
assert.ok(ops.filter((o) => o.op === 'set' && o.o.visible === 0).length === 8, 'stale (over 5 s): hidden');
ops.length = 0;
v.take({ kmh: 3, gear: '', mode: '' }, 8000);
v.draw(true, 8000);
assert.ok(ops.some((o) => o.op === 'setText' && o.t === '3'), 'the new speed');
assert.ok(ops.filter((o) => o.op === 'set' && o.o.visible === 1).length === 4, 'speed only: the right side stays off');
ops.length = 0;
v.draw(false, 8100);
assert.ok(ops.filter((o) => o.op === 'set' && o.o.visible === 0).length >= 4, 'not full size: hidden');
console.log('ok   vitals: full size\'s speed, driving mode and gear drawn, hidden when stale or not full size');
