// BCS NAV: full size's speed and on-board computer page (vitals.js) against a fake renderer client
'use strict';
const assert = require('assert');
const { Vitals, loadFonts, linePixels, PLACES } = require('../vitals.js');
const F = loadFonts();
assert.ok(F.text.glyphs.size >= 70 && F.text.sdf === 8 && F.digits.glyphs.size === 18, 'the fonts: the text\'s, the ten digits, point and minus, the gears\' letters');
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
    const { Hold, RPM_MAX } = require('../../../apps/bcs_nav/right.js'), src = require('fs').readFileSync(require('path').join(__dirname, '../../../apps/bcs_nav/right.js'), 'utf8');
    assert.ok(src.indexOf('FALL_MS = ' + G.FALL_MS) > 0, 'the white line falls as fast as the app says');
    const m = G.barMask(F, '1/min x 1000', 8, String);
    assert.ok(m.length === G.SHEET.w * G.SHEET.h && m.some((x) => x === 255) && m[0] === 0, 'the words, a byte a pixel');
    [G.BAR_FS, G.TEMP_FS].forEach((x) => assert.ok(/gl_FragColor/.test(x) && !/NaN|undefined/.test(x), 'a whole shader'));
    // 1.8.11: bcs-nav-render fills these itself, as matrices (its PROTOCOL.md "Shaders"): a shader with a number of that name is refused, and nothing shows
    [G.BAR_FS, G.TEMP_FS].forEach((x) => assert.ok(!/\bu_(mvp|mv|m|v|p|normal)\b/.test(x), 'no name the renderer keeps for itself'));
    // 1.8.9: revved to 6000 and let go, as the car and the app tell it (a reading every 40 ms), looked at 60 times a second
    const sent = []; let t = 1000;
    const b = new G.Bar({ uniform: (ref, name, x) => { assert.ok(ref === 7 && name === 'u_at' && x.length === 2); sent.push([t, x[0], x[1]]); } }, 7), h = new Hold();
    const rpm = (x) => x < 500 ? 900 : x < 1500 ? 900 + 5.1 * (x - 500) : x < 2500 ? Math.max(900, 6000 - 8 * (x - 1500)) : 900;
    let v0 = null, m0 = null, jump = 0, line = {}, bar = {};
    for (let x = 0; x <= 8000; x += 2) {
        t = 1000 + x;
        if (x % 40 === 0) { const r = rpm(x), top = h.feed(r, RPM_MAX, t); b.show(Math.round(r / RPM_MAX * 1000) / 1000, Math.round(top / RPM_MAX * 1000) / 1000, t); }
        if (x % 16) continue;
        b.step(t);
        const v = b.v.at(t), k = Math.max(v, b.m.at(t));
        assert.ok(Math.abs(b.up[0] - v) < 0.0011 && Math.abs(b.up[1] - k) < 0.0011, 'the cluster has it where it is');
        if (v0 !== null) { jump = Math.max(jump, Math.abs(v - v0)); if (x > 2700) assert.ok(k <= m0 + 1e-9 && m0 - k < 0.012, 'the line comes down evenly, at ' + x + ': ' + [m0, k]); }
        v0 = v; m0 = k; line[x] = k; bar[x] = v;
    }
    assert.ok(jump < 0.022, 'the bar: no step from one 60th to the next over what the engine does: ' + jump);
    assert.ok(bar[2240] < 0.15 && line[2240] > 0.735, 'let go: the bar is down, the white line where it was');
    assert.ok(line[4000] < 0.5 && line[4000] > 0.3 && Math.abs(line[6000] - 900 / RPM_MAX) < 0.005, 'a second later it goes down, to the bar');
    // 1.8.14: what the cluster is sent on the line's way down: every picture, never a jump
    const down = sent.filter((q) => q[0] > 3600 && q[0] < 5400);
    assert.ok(down.length > 90 && down.every((q, i) => !i || (q[2] < down[i - 1][2] && down[i - 1][2] - q[2] < 0.0082)), 'down in small steps: ' + down.length);
    assert.ok(!sent.some((q) => q[0] > 8200), 'at rest: nothing sent');
    assert.ok(!/animate\(/.test(require('fs').readFileSync(require('path').join(__dirname, '../gauges.js'), 'utf8')), 'nothing left to the cluster\'s own clock');
    // 1.8.13: redrawn with the same values all the while (clusterd.js does, for other reasons): the line still comes down in one
    {
        const b2 = new G.Bar({ uniform: () => {} }, 7), h2 = new Hold();
        let T = 0, last = [0, 0], k0 = null, steps = [];
        for (T = 0; T < 7000; T += 4) {
            if (T % 48 === 0) { const r = T < 1200 ? 900 + 4 * T : T < 1900 ? 5700 - 6.8 * (T - 1200) : 900; last = [r / RPM_MAX, h2.feed(r, RPM_MAX, T) / RPM_MAX]; }
            if (T % 48 === 0 || T % 68 === 0) b2.show(last[0], last[1], T);
            if (T % 16) continue;
            const k = Math.max(b2.v.at(T), b2.m.at(T));
            if (T > 2800 && k > 0.14) steps.push(k0 - k);
            k0 = k;
        }
        assert.ok(steps.length > 80 && Math.max.apply(null, steps) - Math.min.apply(null, steps) < 1e-4, 'the line: every step down as big as the last: ' + [Math.min.apply(null, steps), Math.max.apply(null, steps)]);
        // the app away (its values late, or gone): the line still comes down, not at once
        const b3 = new G.Bar({ uniform: () => {} }, 7);
        b3.show(0.9, 0.9, 0); b3.show(0, 0, 100);
        assert.ok(b3.m.at(400) > 0.8 && b3.m.at(2000) < 0.6 && b3.m.at(2000) > 0.3, 'values gone: an even way down too');
    }
    // another scale: the same power at once, no jump of the readout
    b.scale(0.5, t); assert.ok(Math.abs(b.v.at(t) - bar[8000] / 2) < 1e-6 && Math.abs(Math.max(b.v.at(t + 1), b.m.at(t + 1)) - line[8000] / 2) < 1e-3, 'another scale');
    b.scale(2, t + 1);
    t += 5000; b.step(t); const n = sent.length; t += 5000; b.show(b.v.end(), b.m.end(), t); b.step(t); assert.ok(sent.length === n, 'standing still: nothing');
    assert.deepStrictEqual([G.hpSteps(600).n, G.hpSteps(900).n, G.hpSteps(1200).n, G.hpSteps(1200).label(6)], [6, 9, 6, '12']);
}
assert.deepStrictEqual(require('../clusterd.js').speedsIn('{"a":"statusDisplayedSpeed","b":{"speedVehicle":1},"c":"statusDisplayedSpeed","d":"x"}'), ['speedVehicle', 'statusDisplayedSpeed']);
const M1 = require('../../../apps/bcs_nav/model.js'), trip1 = () => ({ page: 'trip', rows: [['8', 'L'], ['1', 'km'], ['2', 'km']] });
const ops = [];
let next = 1;
const cr = {
    font: (o) => { ops.push({ op: 'font', o: o }); return next++; },
    image: (o) => { ops.push({ op: 'image', o: o }); return next++; },
    pixels: () => true,
    text: (o) => { ops.push({ op: 'text', o: o }); return next++; },
    setText: (ref, t) => { ops.push({ op: 'setText', ref: ref, t: t }); return true; },
    textStyle: () => true,
    asset: () => next++, bind: () => {}, uniform: (ref, name, v) => { ops.push({ op: 'uniform', name: name, v: v }); },
    effect: (o) => { ops.push({ op: 'effect', o: o }); return next++; },
    animate: (ref, o) => { ops.push({ op: 'animate', ref: ref, o: o }); return 1; },
    set: (ref, o) => { ops.push({ op: 'set', ref: ref, o: o }); },
    drop: (ref) => { ops.push({ op: 'drop', ref: ref }); },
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
assert.strictEqual(ops.filter((o) => o.op === 'text').length, 3, 'the speed, its unit, the driving mode');
assert.ok(ops.some((o) => o.op === 'setText' && o.t === '52') && seen(1) === 4, 'the left side only: no page, no mode');
const texts = () => ops.filter((o) => o.op === 'setText').map((o) => o.t);
const show = (right, t) => { ops.length = 0; v.take({ kmh: 52, right: right }, t); v.draw(true, t); };
ops.length = 0; v.take({ kmh: 52, mode: 'SPORT PLUS' }, 1100); v.draw(true, 1100);
assert.ok(texts().includes('SPORT PLUS') && seen(1) === 1, 'the driving mode under the speed');
ops.length = 0; v.draw(true, 1100); assert.ok(ops.every((o) => o.op === 'setText' && o.t !== 'SPORT PLUS'), 'the same mode: not sent again');
v.take({ kmh: 52, mode: '<b>' }, 1100); v.draw(true, 1100); assert.strictEqual(seen(0), 1, 'no mode: hidden');
show({ page: 'media', title: 'Shape of You', artist: 'Ed Sheeran', pos: 84, dur: 225, art: 'a' }, 1500);
assert.ok(['Shape of You', 'Ed Sheeran', '1:24', '3:45'].every((t) => texts().includes(t)), 'media');
const id = Buffer.alloc(RS.ART * RS.ART * 3, 9);
let px = 0; cr.pixels = () => { px++; return true; };
v.right.takeArt({ id: 'a', w: RS.ART, px: id.toString('base64') });
v.draw(true, 1500); v.draw(true, 1500);
assert.strictEqual(px, 1, 'the cover drawn once');
{
    const c = RS.coverPixels(id), C = RS.COVER, at = (x, y) => c[(Math.floor((y - C.y) * C.ih / C.h) * C.iw + Math.floor((x - C.x) * C.iw / C.w)) * 4 + 3];
    assert.ok(at(1500, 300) === 102 && at(1690, 300) > 80 && RS.ART_SEEN === 0.4, 'the cover fills the dial, 40 % of it seen');
    assert.ok(at(1500, 500) === 140 && RS.ART_FOOT === 0.55, 'the map shows behind the words too');
    assert.ok(at(1222, 300) < 10 && at(1768, 360) === 0 && at(1760, 120) === 0 && at(1500, 597) < 5, 'faded into the map, off the dial\'s curve and its foot');
}
let asked = 0;
v.right.o.titlePicture = (t, a, w, cb) => { asked++; cb(Buffer.alloc(RS.TITLE.w * RS.TITLE.h * 4)); };
show({ page: 'media', title: '\u7a3b\u9999', artist: 'Jay', pos: 1, dur: 9, art: 'a' }, 1600); v.draw(true, 1600);
assert.ok(asked === 1 && px === 2, 'a Chinese title: one picture, once');
const pw = (hp, rpm, o) => Object.assign({ page: 'power', hp: hp, pf: hp / 600, ph: hp / 600, pm: 600, rpm: rpm, rf: rpm / 8000, rh: rpm / 8000, oil: 104, water: null }, o);
let bytes = 0; cr.pixels = (ref, rects, p) => { px++; bytes += p.length; return true; };
px = 0;
show(pw(136, 2500), 1700);
assert.ok(['hp', 'rpm', '104', '--'].every((t) => texts().includes(t)) && px === 2 && ops.filter((o) => o.op === 'effect').length === 0 && seen(0) >= 3, 'power: made ahead while media showed (1.8.19), only its values sent now; the page before hidden');
assert.deepStrictEqual(ops.filter((o) => o.name === 'u_num').map((o) => [o.v[0], o.v[3]]), [[600, 1], [8000, 1]], 'the readouts, counted by the shader');
ops.length = 0;
v.draw(true, 1700);
assert.ok(px === 2 && ops.every((o) => o.op === 'setText'), 'the same values: nothing sent');
bytes = 0; show(pw(150, 2600), 1750);
v.right.frame(1800);
assert.ok(px === 2 && bytes === 0 && ops.filter((o) => o.name === 'u_at').length === 2 && v.right.frame(1810) && !v.right.frame(9000), 'moved: no pixels, one message a bar; then at rest');
show(pw(150, 2600, { pm: 800 }), 1760);
assert.ok(px === 3, 'another scale: that bar\'s words alone sent again');
assert.ok(v.right.page === 'power' && RS.clean({ page: 'temps', rows: [] }) === null, 'no temperature page any more');
show({ page: 'tyres', unit: 'bar', t: [['2.4', '32\u00b0C'], ['2.5', ''], ['1.9', '34\u00b0C', true], ['2.6', '35\u00b0C']] }, 1900);
assert.ok(['bar', '2.4', '1.9', '32', '\u00b0C'].every((t) => texts().includes(t)) && px === 5, 'tyres: the dark patch and the car ' + px);
v.draw(true, 1900); assert.strictEqual(px, 5, 'the same: the car not drawn again');
show({ page: 'tyres', unit: 'bar', t: [['2.4', '32\u00b0C', 1], ['2.5', '', 1], ['1.9', '34\u00b0C', 3], ['2.1', '35\u00b0C', 2]] }, 1950);
assert.strictEqual(px, 6, 'a tyre\'s colour: the car drawn once');
{
    const C = require('../car.js'), c = C.carPixels([1, 2, 3, 0]), at = (l, a) => { const i = (C.WHEELS[a] * C.K * C.W + (l ? 4 : C.W - 5)) * 4; return Array.from(c.slice(i, i + 3)); };
    assert.deepStrictEqual([at(1, 0), at(0, 0), at(1, 1), at(0, 1)], [1, 2, 3, 0].map((l) => C.TYRE[l]), 'green, orange, red, not known');
}
ops.length = 0;
v.draw(true, 9000);
assert.ok(seen(0) >= 12 && seen(1) === 0, 'stale (over 5 s): all hidden');
v.take({ kmh: 3 }, 9500); v.draw(true, 9500);
ops.length = 0;
v.draw(false, 9600);
assert.strictEqual(seen(0), 4, 'the map off: hidden');
show({ page: 'gforce', x: 0.6, y: 0.8, g: 1, max: 1 }, 10000);
assert.ok(texts().includes('1.00') && texts().includes('max 1.00 g') && ops.some((o) => o.name === 'u_max'), 'G-force');
show({ page: 'gforce', x: 0, y: 0, g: 0, max: 1 }, 10050); ops.length = 0;
assert.ok(v.right.frame(10070) && ops.length === 1 && ops[0].name === 'u_at' && !v.right.frame(11000), 'the dot on its way, then at rest');
show({ page: 'gforce', x: 3, y: 0, g: 3, max: 3 }, 12000); ops.length = 0; v.right.frame(13000);
assert.ok(Math.abs(ops.filter((o) => o.name === 'u_at').pop().v[0] - 1) < 1e-9, 'past the outer ring: on it');
show({ page: 'trip', rows: [['12.3', 'L/100 km'], ['', ''], ['48213', 'km']] }, 13500);
assert.ok(['12.3', 'L/100 km', '--', '48213', 'km'].every((t) => texts().includes(t)), 'consumption, range, mileage');
assert.deepStrictEqual(RS.clean({ page: 'trip', rows: [['<b>', 'x']] }).rows[0][0], '');
{   // 1.8.17: every reading fits its box: seven digits of mileage, and the unit after it inside the dial
    const F = require('../vitals.js').loadFonts(), far = F.digits.measure('8888888', RS.ROWS.value).width;
    assert.ok(far <= RS.ROWS.w && F.digits.measure('88.8', RS.ROWS.value).width <= RS.ROWS.w, 'the mileage whole: ' + far);
    const end = RS.ROWS.x + 12 + F.text.measure('km', RS.ROWS.unit).width, six = F.digits.measure('888888', RS.ROWS.value).width, Y = RS.ROWS.y[2] + 73;
    assert.ok(require('../layout.js').inRing(end + six, Y, 0) && require('../layout.js').ringAlpha(end + far, Y, require('../layout.js').EDGES.tight, 6 - 64, false) > 0.5, 'and its unit inside the dial');
    // after an engine's idling (a change now and then) the bar follows as it does with steady readings
    const G = require('../gauges.js'), behind = (idle, gap) => {
        const b = new G.Bar({ uniform: () => {} }, 1), way = (t) => 0.1 + Math.max(0, t) / 1000; let sum = 0, n = 0;
        for (let t = -5000; t < 700; t++) { if (t < 0 ? t % idle === 0 : t % gap === 0) b.show(t < 0 ? 0.1 + (t / idle % 2 ? 0.0005 : 0) : way(t), 0, t); if (t >= 0) { sum += way(t) - b.v.at(t); n++; } }
        return sum / n * 1000;
    };
    [20, 40, 100].forEach((g) => [g, 120, 350].forEach((i) => assert.ok(behind(i, g) < g + 35, 'readings ' + g + ' ms apart, idle ' + i + ': ' + behind(i, g) + ' ms behind')));
    // one picture's messages go as one
    const did = [], w = new Vitals({ sock: { cork: () => did.push('c'), uncork: () => did.push('u') } });
    assert.ok(w.together(() => did.push('x')) === 2 && did.join('') === 'cxu');
}
show({ page: 'empty' }, 14000); assert.ok(seen(1) === 0 && seen(0) > 8, 'empty: the page before hidden, nothing shown');
ops.length = 0; v.place(true); v.place(true);
assert.ok(ops.length === 5 && ops.every((o) => o.o.x + o.o.w <= 520), 'ACC: the speed and mode left of the arrow, once'); v.place(false);
{   // 1.8.14: made ahead, hidden, the panel kept loaded; the map held back only where it was there first
    const go = (first) => {
        ops.length = 0;
        const c2 = Object.assign({}, cr, { preload: true, othersFps: true }), w = new Vitals(c2, () => {}), has = (k, x) => ops.filter((o) => o.op === 'set' && o.o[k] === x).length;
        if (first) { w.prepare(true, 1000); w.prepare(true, 1100); }
        return { w: w, has: has };
    };
    const a = go(true), made = () => ops.filter((o) => ['font', 'image', 'text', 'effect'].includes(o.op));
    assert.ok(a.has('preload', 1) === 1 && made().filter((o) => o.op === 'effect').length === 5 && made().every((o) => !o.o.visible) && seen(1) === 0, 'ahead: the chosen page (power) made once, nothing shows');
    const n = made().length;
    a.w.take(Object.assign({ kmh: null, mode: 'COMFORT' }, { right: pw(0, 850) }), 9000); a.w.draw(true, 9000);
    assert.ok(made().slice(n).every((o) => !o.o.visible) && texts().includes('--') && texts().includes('COMFORT') && seen(1) > 8 && !a.has('others_fps', 15), 'the map there: only shown (1.8.19: the next page made ahead, hidden); no speed yet: the rest all the same');
    a.w.draw(false, 9100); a.w.prepare(false, 9200); a.w.prepare(false, 9300);
    assert.strictEqual(a.has('preload', 0), 1, 'full size off: the scene let go');
    const b = go(false);
    b.w.take({ kmh: 5, right: null }, 1000); b.w.draw(true, 1000); b.w.draw(true, 2000);
    assert.ok(b.has('others_fps', 15) === 1 && !b.has('others_fps', 0), 'late: the map held back');
    b.w.draw(true, 3100); assert.strictEqual(b.has('others_fps', 0), 1, 'for 2 s');
}
{   // 1.8.18: one page's layers at a time (1.8.19: and the next): every page in turn stays well under bcs-nav-render's 64 a client
    let n2 = 1000; const live = new Set(), c3 = Object.assign({}, cr, { preload: true });
    ['font', 'image', 'text', 'effect', 'asset'].forEach((k) => { c3[k] = (o) => { const r = n2++; if (k !== 'asset' && k !== 'font') live.add(r); return r; }; });
    c3.drop = (ref) => live.delete(ref);
    const w = new Vitals(c3, () => {});
    w.prepare(true, 1000);
    let most = 0;
    const pages = [pw(0, 850), { page: 'tyres', unit: 'bar', t: [['2.4', '30\u00b0C', 0], ['2.4', '30\u00b0C', 0], ['2.5', '31\u00b0C', 0], ['2.5', '31\u00b0C', 0]] },
        { page: 'media', title: 'x', artist: 'y', pos: 1, dur: 9 }, { page: 'gforce', x: 0.1, y: 0.2, g: 0.2, max: 0.5 },
        { page: 'trip', rows: [['8.1', 'l/100km'], ['420', 'km'], ['123456', 'km']] }, { page: 'gear', gear: 'D4' }, { page: 'empty' }];
    for (let round = 0; round < 3; round++) pages.forEach((r, i) => { const t = 20000 + round * 1000 + i * 100; w.take({ kmh: 50, mode: 'COMFORT', right: r }, t); w.draw(true, t); most = Math.max(most, live.size); });
    assert.ok(most <= 45, 'every page in turn, three times: at most ' + most + ' layers at once');
    w.take({ kmh: 50, right: pw(0, 850) }, 30000); w.draw(true, 30000);
    assert.ok(w.right.gauge && Object.keys(w.right.pages).sort().join() === 'power,tyres', 'power again: it and the next page (tyres) alone');
}
{   // 1.8.20: the car's photo (2026-12-20): a page dropped and made again has its units after its numbers, every time
    let n4 = 1; const at = new Map(), said = new Map(), c4 = Object.assign({}, cr);
    ['image', 'text', 'effect', 'asset', 'font'].forEach((k) => { c4[k] = (o) => { at.set(n4, o && o.x); return n4++; }; });
    c4.set = (ref, o) => { if (o.x !== undefined) at.set(ref, o.x); };
    c4.setText = (ref, t) => { said.set(ref, t); return true; };
    c4.drop = (ref) => { at.delete(ref); said.delete(ref); };
    const w = new Vitals(c4, () => {});
    const trip = { page: 'trip', rows: [['12.4', 'L/100 km'], ['767', 'km'], ['137021', 'km']] };
    const tyre = { page: 'tyres', unit: 'bar', t: [0, 1, 2, 3].map(() => ['2.4', '30\u00b0C', 1]) };
    let T = 40000; const go = (r) => { T += 100; w.take({ kmh: 91, right: r }, T); w.draw(true, T); return w.right.pages[r.page]; };
    for (let round = 0; round < 3; round++) {
        const L = go(trip);
        [0, 1, 2].forEach((i) => assert.ok(at.get(L['u' + i].ref) >= RS.ROWS.x + F.digits.measure(trip.rows[i][0], RS.ROWS.value).width + 11, 'round ' + round + ': ' + trip.rows[i][1] + ' after ' + trip.rows[i][0]));
        go({ page: 'empty' }); go({ page: 'media', title: 'x', artist: 'y', pos: 1, dur: 9 });
        const P = go(pw(0, 850)); assert.ok(at.get(P.dOil.ref) >= RS.P.oil.x + F.digits.measure('104', RS.P.oil.h).width - 1, 'the oil\'s degree sign');
        const Y = go(tyre); [1, 3].forEach((i) => assert.ok(at.get(Y['d' + i].ref) > at.get(Y['c' + i].ref) + F.digits.measure('30', 22).width, 'the tyres\' too'));
        go({ page: 'gforce', x: 0, y: 0, g: 0, max: 0 });
    }
    // the gear page
    const S = (g) => { const L = go({ page: 'gear', gear: g }); assert.strictEqual(Object.keys(L).sort().join(), 'dark,gear,line', 'the gear and the line, no word'); return said.get(L.gear.ref); };
    assert.deepStrictEqual(['P', 'R', 'N', 'D4', 'S3', 'M2', 'D', ''].map(S), ['P', 'R', 'N', 'D4', 'S3', 'M2', 'D', '--']);
    assert.deepStrictEqual(['D0', 'X', 'P1', 'M10', 4].map((g) => RS.clean({ page: 'gear', gear: g }).gear), ['', '', '', 'M10', '']);
    const l = PLACES.left.line, m = RS.GEAR.line;
    assert.ok(m.y === l.y && m.w === l.w && m.x === 1920 - l.x - l.w && RS.GEAR.gear.y === PLACES.left.speed.y && RS.GEAR.gear.h === PLACES.left.speed.h, 'the speed\'s mirror image');
    assert.ok(F.digits.measure('M10', 56).width < RS.GEAR.gear.w && Array.from('PRNDSM').every((k) => F.digits.glyphs.has(k.charCodeAt(0))), 'every letter there');
}
{   // 1.8.21: the power page: the left side a gauge too, its top and unit the driver's, its colour the driving mode's
    const { GAUGE } = require('../vitals.js'); let n5 = 1; const L5 = new Map(), uni = [], pix = [];
    const c5 = Object.assign({}, cr);
    ['image', 'text', 'effect', 'asset', 'font'].forEach((k) => { c5[k] = (o) => { L5.set(n5, Object.assign({ k: k }, o)); return n5++; }; });
    c5.set = (ref, o) => Object.assign(L5.get(ref), o); c5.setText = (ref, t) => { L5.get(ref).s = t; return true; }; c5.drop = (ref) => L5.delete(ref);
    c5.uniform = (ref, name, v) => uni.push([ref, name, v]); c5.pixels = (ref) => { pix.push(ref); return true; };
    const w = new Vitals(c5, () => {}); let T = 50000;
    const go = (o, r) => { T += 100; w.take(Object.assign({ kmh: 165, unit: 'km/h', max: 330, gear: 'D4', mode: 'COMFORT', right: r || pw(100, 2000) }, o), T); w.draw(true, T); };
    const on = (k) => L5.get(w.refOf(w.layers[k])).visible === 1, said = (k) => L5.get(w.layers[k].ref).s, at = (k) => { const l = L5.get(w.refOf(w.layers[k])); return [l.x, l.y]; };
    go();
    assert.ok(['gDark', 'gBar', 'gSpeed', 'gUnit', 'gGear', 'lineL', 'mode'].every(on) && !['backL', 'speed', 'unit'].some(on), 'the gauge in the plain speed\'s place');
    assert.deepStrictEqual([said('gSpeed'), said('gUnit'), said('gGear'), said('mode'), at('mode')], ['165', 'km/h', 'D4', 'COMFORT', [GAUGE.mode.x, GAUGE.mode.y]]);
    const bar = w.layers.gBar, last = (ref, name) => uni.filter((u) => u[0] === ref && u[1] === name).pop()[2];
    w.frame(T + 5000); assert.ok(Math.abs(last(bar, 'u_at')[0] - 0.5) < 1e-9 && last(bar, 'u_n')[0] === 11, '165 of 330: half way; a number each 30');
    const hp = w.right.pages.power.hp, rgbOf = (ref) => last(ref, 'u_c2').map((x) => Math.round(x * 255));
    assert.deepStrictEqual([rgbOf(bar), rgbOf(hp)], [G.TONES.comfort[2], G.TONES.comfort[2]], 'comfort: orange, all three');
    go({ mode: 'SPORT PLUS' }); w.frame(T + 200); const mid = rgbOf(bar); assert.ok(mid[1] < 78 && mid[1] > 58, 'on its way'); w.frame(T + 500);
    assert.deepStrictEqual([rgbOf(bar), rgbOf(hp), rgbOf(w.right.pages.power.rpm)], [G.TONES.sport[2], G.TONES.sport[2], G.TONES.sport[2]], 'sport: red');
    const q = uni.length; w.frame(T + 9000); w.frame(T + 9100); assert.strictEqual(uni.length, q, 'at rest: nothing sent');
    go({ mode: 'ECO PRO' }); w.frame(T + 500); assert.deepStrictEqual(rgbOf(bar), G.TONES.eco[2], 'eco: blue');
    const pn = pix.length; go({ kmh: 60, unit: 'mph', max: 200, mode: 'ECO PRO' }); w.frame(T + 900);
    assert.ok(said('gUnit') === 'mph' && pix.length === pn + 1 && last(bar, 'u_n')[0] === 10 && Math.abs(last(bar, 'u_at')[0] - 0.3) < 1e-9, 'miles, up to 200: its words drawn once');
    go({ kmh: 999, max: 5 }); go({ kmh: 399, max: 330 }); w.frame(T + 900); assert.strictEqual(last(bar, 'u_at')[0], 1, 'past its top: full');
    go({}, trip1()); assert.ok(!['gDark', 'gBar', 'gSpeed', 'gUnit', 'gGear'].some(on) && ['backL', 'speed', 'unit', 'lineL', 'mode'].every(on), 'another page: the plain speed');
    assert.deepStrictEqual([at('mode'), at('lineL')], [[PLACES.left.mode.x, PLACES.left.mode.y], [PLACES.left.line.x, PLACES.left.line.y]], 'in its own place');
    go({ mode: 'SPORT' }, trip1()); go({ mode: 'SPORT' }); assert.deepStrictEqual(rgbOf(w.right.pages.power.hp), G.TONES.sport[2], 'changed while away: right when it comes');
    w.place(true); go(); assert.ok(!on('gBar') && on('speed'), 'ACC: the map is there: no gauge'); w.place(false); go(); assert.ok(on('gBar'));
    w.draw(false, T); assert.ok(!['gBar', 'gSpeed', 'mode', 'lineL'].some(on), 'the map off: hidden');
    M1.CHOICES.spd_max.forEach((m) => { const s = G.speedSteps(m[0]); assert.ok(s.n <= 11 && s.label(s.n) === String(m[0]), 'a scale for ' + m[0]); });
    M1.CHOICES.spd_max.forEach((m) => assert.ok(m[0] >= 100 && m[0] <= 400));
    ['SPORT INDIVIDUAL', 'COMFORT INDIVIDUAL', 'ECO PRO INDIVIDUAL'].forEach((m) => assert.ok(F.bold.measure(m, GAUGE.mode.h).width <= GAUGE.mode.w, m + ' fits'));
    assert.ok(!/\bu_(mvp|mv|m|v|p|normal)\b|NaN|undefined/.test(G.SPEED_FS + G.BAR_FS));
}
console.log('ok   vitals: the speed, the pages of the right side (one made at a time), hidden when stale or with no live map');
