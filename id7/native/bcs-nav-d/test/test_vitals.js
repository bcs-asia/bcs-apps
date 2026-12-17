// BCS NAV: full size's speed and on-board computer page (vitals.js) against a fake renderer client
'use strict';
const assert = require('assert');
const { Vitals, loadFonts, linePixels, PLACES } = require('../vitals.js');
const F = loadFonts();
assert.ok(F.text.glyphs.size >= 70 && F.text.sdf === 8 && F.digits.glyphs.size === 10, 'the fonts: the text\'s, the ten digits');
assert.strictEqual(F.digits.measure('111', 56).width, F.digits.measure('888', 56).width, 'every digit as wide: the speed does not jump');
const L = PLACES.left, R = PLACES.right;
assert.ok(F.digits.measure('288', L.speed.h).width <= L.speed.w && F.text.measure('km/h', L.unit.h).width <= L.unit.w, 'the speed fits');
['12.4 l/100km', '17.12.2026', '65534 km', '4094:59 h', '120\u00b0C'].forEach((t) => assert.ok(F.text.measure(t, R.bcValue.h).width <= R.bcValue.w, t + ' fits'));
assert.ok(F.text.measure('\u00d8 CONSUMPTION', R.bcLabel.h).width <= R.bcLabel.w, 'the longest label fits');
assert.strictEqual(R.line.x, 1920 - L.line.x - L.line.w, 'the right line mirrors the left');
const ln = linePixels(321, 4, false), lm = linePixels(321, 4, true);
assert.ok(ln[(321 + 240) * 4 + 3] === 0 && ln[(321 + 100) * 4 + 3] === 255 && lm[(321 + 80) * 4 + 3] === 0, 'the line and its break');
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
const seen = (n) => ops.filter((o) => o.op === 'set' && o.o.visible === n).length;
v.take({ kmh: 52.4 }, 1000);
v.draw(false, 1000);
assert.ok(!ops.length, 'no live full-size map: nothing made');
v.draw(true, 1000);
assert.strictEqual(ops.filter((o) => o.op === 'font').length, 2, 'two small atlases');
assert.strictEqual(ops.filter((o) => o.op === 'text').length, 4, 'four text layers');
assert.ok(ops.some((o) => o.op === 'setText' && o.t === '52') && seen(1) === 4, 'the left side only: no page known');
ops.length = 0;
v.take({ kmh: 52, bc: { label: 'RANGE', value: '412 km' } }, 1500);
v.draw(true, 1500);
assert.ok(ops.some((o) => o.op === 'setText' && o.t === 'RANGE') && ops.some((o) => o.op === 'setText' && o.t === '412 km') && seen(1) === 4, 'the page');
ops.length = 0;
v.draw(true, 7000);
assert.strictEqual(seen(0), 8, 'stale (over 5 s): all hidden');
v.take({ kmh: 3 }, 8000);
v.draw(true, 8000);
ops.length = 0;
v.draw(false, 8100);
assert.strictEqual(seen(0), 4, 'the map off: hidden');
console.log('ok   vitals: the speed and the on-board computer page, hidden when stale or with no live map');
