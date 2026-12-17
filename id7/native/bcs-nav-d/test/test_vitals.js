// BCS NAV: full size's speed and on-board computer page (vitals.js) against a fake renderer client
'use strict';
const assert = require('assert');
const { Vitals, loadFonts, linePixels, PLACES } = require('../vitals.js');
const F = loadFonts();
assert.ok(F.text.glyphs.size >= 70 && F.text.sdf === 8 && F.digits.glyphs.size === 10, 'the fonts: the text\'s, the ten digits');
assert.strictEqual(F.digits.measure('111', 56).width, F.digits.measure('888', 56).width, 'every digit as wide: the speed does not jump');
const L = PLACES.left;
assert.ok(F.digits.measure('288', L.speed.h).width <= L.speed.w && F.text.measure('km/h', L.unit.h).width <= L.unit.w, 'the speed fits');
const ln = linePixels(321, 4);
assert.ok(ln[(321 + 240) * 4 + 3] === 0 && ln[(321 + 100) * 4 + 3] === 255, 'the line and its break');
const RS = require('../rightside.js');
assert.ok(F.bold.measure('TRANSMISSION', 26).width <= 230 && Array.from('OIL COOLANT lb-ft Nm hp \u00b0C').every((c) => F.bold.glyphs.has(c.codePointAt(0))) && RS.fit(F.text, 'Bohemian Rhapsody (Remastered 2011)', 39, RS.TEXT_W).endsWith('...'), 'labels fit, long titles cut');
assert.strictEqual(RS.clock(84), '1:24'); assert.strictEqual(RS.clock(3723), '1:02:03');
assert.ok(RS.clean({ page: 'nope' }) === null && RS.clean(null) === null, 'no page');
const b0 = RS.barPixels(0), b1 = RS.barPixels(1), mid = (10 * RS.BAR.w + 120) * 4;
assert.ok(b0[mid] < 120 && b1[mid] > 150, 'the bar empty, full');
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
assert.strictEqual(ops.filter((o) => o.op === 'font').length, 3, 'three small atlases');
assert.strictEqual(ops.filter((o) => o.op === 'text').length, 2, 'the speed and its unit');
assert.ok(ops.some((o) => o.op === 'setText' && o.t === '52') && seen(1) === 4, 'the left side only: no page');
const texts = () => ops.filter((o) => o.op === 'setText').map((o) => o.t);
const show = (right, t) => { ops.length = 0; v.take({ kmh: 52, right: right }, t); v.draw(true, t); };
show({ page: 'media', title: 'Shape of You', artist: 'Ed Sheeran', pos: 84, dur: 225, art: 'a' }, 1500);
assert.ok(['Shape of You', 'Ed Sheeran', '1:24', '3:45'].every((t) => texts().includes(t)), 'media');
const id = Buffer.alloc(RS.ART * RS.ART * 3, 9);
let px = 0; cr.pixels = () => { px++; return true; };
v.right.takeArt({ id: 'a', w: RS.ART, px: id.toString('base64') });
v.draw(true, 1500); v.draw(true, 1500);
assert.strictEqual(px, 1, 'the cover drawn once');
{
    const c = RS.coverPixels(id), C = RS.COVER, at = (x, y) => c[(Math.floor((y - C.y) * C.ih / C.h) * C.iw + Math.floor((x - C.x) * C.iw / C.w)) * 4 + 3];
    assert.ok(at(1500, 300) === 255 && at(1690, 300) > 200, 'the cover fills the dial');
    assert.ok(at(1222, 300) < 10 && at(1768, 360) === 0 && at(1760, 120) === 0 && at(1500, 597) < 5, 'faded into the map, off the dial\'s curve and its foot');
}
let asked = 0;
v.right.o.titlePicture = (t, a, w, cb) => { asked++; cb(Buffer.alloc(RS.TITLE.w * RS.TITLE.h * 4)); };
show({ page: 'media', title: '\u7a3b\u9999', artist: 'Jay', pos: 1, dur: 9, art: 'a' }, 1600); v.draw(true, 1600);
assert.ok(asked === 1 && px === 2, 'a Chinese title: one picture, once');
show({ page: 'power', tq: 136, tu: 'lb-ft', tf: 0.2, hp: 18, pf: 0.03 }, 1700);
assert.ok(['136', 'lb-ft', '18', 'hp'].every((t) => texts().includes(t)) && px === 4 && seen(0) >= 3, 'power: two bars; the page before hidden');
v.draw(true, 1700);
assert.strictEqual(px, 4, 'the same values: nothing sent');
show({ page: 'temps', rows: [['OIL', '90\u00b0C'], ['COOLANT', '89\u00b0C'], ['TRANSMISSION', '78\u00b0C']] }, 1800);
assert.ok(['90', '\u00b0C', 'TRANSMISSION'].every((t) => texts().includes(t)), 'temperatures');
show({ page: 'tyres', unit: 'bar', t: [['2.4', '32\u00b0C'], ['2.5', ''], ['1.9', '34\u00b0C', true], ['2.6', '35\u00b0C']] }, 1900);
assert.ok(['bar', '2.4', '1.9'].every((t) => texts().includes(t)), 'tyres');
ops.length = 0;
v.draw(true, 9000);
assert.ok(seen(0) >= 12 && seen(1) === 0, 'stale (over 5 s): all hidden');
v.take({ kmh: 3 }, 9500); v.draw(true, 9500);
ops.length = 0;
v.draw(false, 9600);
assert.strictEqual(seen(0), 4, 'the map off: hidden');
console.log('ok   vitals: the speed, the four pages of the right side, hidden when stale or with no live map');
