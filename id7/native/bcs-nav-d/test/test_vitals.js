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
assert.ok(RS.fit(F.text, 'Bohemian Rhapsody (Remastered 2011)', 39, RS.TEXT_W).endsWith('...'), 'long titles cut');
assert.strictEqual(RS.clock(84), '1:24'); assert.strictEqual(RS.clock(3723), '1:02:03');
assert.ok(RS.clean({ page: 'nope' }) === null && RS.clean(null) === null, 'no page');
// 1.8.6: the gauges
const G = require('../gauges.js');
{
    const g = G.barPair(F, '1/min x 1000', 8, String), at = (b, x, y) => Array.from(b.slice((y * g.w + x) * 4, (y * g.w + x) * 4 + 4));
    const y = g.y0 + 100, x = g.left + Math.round((g.y1 - y) * G.SL) + 10;
    assert.ok(at(g.on, x, y)[0] > 200 && at(g.off, x, y)[0] < 90, 'lit, unlit');
    assert.ok(G.cutOf(g, 0) === g.y1 && G.cutOf(g, 1) === g.y0 && G.cutOf(g, 9) === g.y0, 'empty, full, over');
    // moved by changed rows only: the same picture as drawn whole
    let was = null; const pic = Buffer.alloc(g.w * g.h * 4);
    [0.2, 0.21, 0.9, 0.5, 0.505, 0, 1].forEach((f) => {
        const cut = G.cutOf(g, f), r = G.changed(g, was, cut);
        G.rows(g, cut, true, r[0], r[1]).copy(pic, r[0] * g.w * 4);
        was = cut;
        assert.ok(pic.equals(G.rows(g, cut, true, 0, g.h)), 'the picture at ' + f);
    });
    assert.deepStrictEqual([G.hpSteps(600).n, G.hpSteps(1000).n, G.hpSteps(1000).label(5)], [6, 5, '10']);
}
assert.deepStrictEqual(require('../clusterd.js').speedsIn('{"a":"statusDisplayedSpeed","b":{"speedVehicle":1},"c":"statusDisplayedSpeed","d":"x"}'), ['speedVehicle', 'statusDisplayedSpeed']);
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
const pw = (hp, rpm, o) => Object.assign({ page: 'power', hp: hp, pf: hp / 600, pm: 600, rpm: rpm, rf: rpm / 8000, oil: 104, water: null }, o);
let bytes = 0; cr.pixels = (ref, rects, p) => { px++; bytes += p.length; return true; };
px = 0;
show(pw(136, 2500), 1700);
assert.ok(['136', 'hp', '2500', 'rpm', '104', '--'].every((t) => texts().includes(t)) && px === 5 && seen(0) >= 3, 'power: four gauges and their dark patch; the page before hidden');
v.draw(true, 1700);
assert.strictEqual(px, 5, 'the same values: nothing sent');
bytes = 0; show(pw(150, 2600), 1750);
assert.ok(px === 7 && bytes < 20000, 'moved a little: two gauges, a few rows');
show(pw(150, 2600, { pm: 800 }), 1760);
assert.ok(px === 8, 'another scale: that bar alone drawn again');
assert.ok(v.right.page === 'power' && RS.clean({ page: 'temps', rows: [] }) === null, 'no temperature page any more');
show({ page: 'tyres', unit: 'bar', t: [['2.4', '32\u00b0C'], ['2.5', ''], ['1.9', '34\u00b0C', true], ['2.6', '35\u00b0C']] }, 1900);
assert.ok(['bar', '2.4', '1.9'].every((t) => texts().includes(t)), 'tyres');
ops.length = 0;
v.draw(true, 9000);
assert.ok(seen(0) >= 12 && seen(1) === 0, 'stale (over 5 s): all hidden');
v.take({ kmh: 3 }, 9500); v.draw(true, 9500);
ops.length = 0;
v.draw(false, 9600);
assert.strictEqual(seen(0), 4, 'the map off: hidden');
console.log('ok   vitals: the speed, the three pages of the right side, hidden when stale or with no live map');
