// BCS NAV 1.5.0: the on-board computer page follows the BC button (apps/bcs_nav/bc.js)
'use strict';
const assert = require('assert');
const path = require('path');
const { Follow, line, consUnit, PAGES } = require(path.join(__dirname, '..', '..', 'apps', 'bcs_nav', 'bc.js'));

let f = new Follow('');
assert.strictEqual(f.page(), 'range', 'first: range');
assert.strictEqual(f.select(10), false, 'the first selection is the page shown');
assert.ok(f.select(11) && f.page() === 'cons', 'a new number: the next page');
assert.ok(f.select(12) && f.page() === 'speed');
assert.ok(f.select(10) && f.page() === 'range', 'a number seen before: its page');
assert.strictEqual(f.select(10), false, 'the same number again: nothing');
// kept across a restart
const g = new Follow(f.save());
g.select(11);
assert.strictEqual(g.page(), 'cons', 'learned numbers kept');
// the user's correction: the cluster shows average speed at 11
g.step(1);
assert.strictEqual(g.page(), 'speed');
g.select(12);
assert.strictEqual(g.page(), 'trip', 'learning starts again from the correction');
g.select(11);
assert.strictEqual(g.page(), 'speed', 'the corrected number kept');
// a bad save
assert.strictEqual(new Follow('{nope').page(), 'range');
// the tap where the selection is not seen
f = new Follow('');
f.tap();
assert.strictEqual(f.page(), 'cons');
// the lines
const live = { range: 412.4, cons: 12.44, consUnit: 'l/100km', speedAvg: 48.2, speedUnit: 'km/h', trip: 123, tripMin: 83, oil: 98 };
assert.deepStrictEqual(line('range', live, 0), { label: 'RANGE', value: '412 km' });
assert.deepStrictEqual(line('cons', live, 0), { label: '\u00d8 CONSUMPTION', value: '12.4 l/100km' });
assert.deepStrictEqual(line('speed', live, 0), { label: '\u00d8 SPEED', value: '48 km/h' });
assert.strictEqual(line('time', live, 0).value, '1:23 h');
assert.strictEqual(line('oil', live, 0).value, '98\u00b0C');
assert.strictEqual(line('range', { range: null }, 0).value, '--', 'not known yet');
assert.ok(/^\d\d\.\d\d\.\d{4}$/.test(line('date', live, Date.now()).value));
assert.strictEqual(consUnit(1), 'l/100km');
assert.strictEqual(consUnit(4), 'km/l');
assert.strictEqual(consUnit(7), null);
assert.ok(PAGES.length >= 5);
console.log('ok   app: the on-board computer page follows the BC button, learned, kept, corrected');
