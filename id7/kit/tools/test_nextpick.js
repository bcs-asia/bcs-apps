'use strict';
// BCS: next_pick.js - which video comes next (Next, the steering wheel, autoplay). node kit/tools/test_nextpick.js
const assert = require('assert');
const { pickNext, isMusic, isKpop, scriptOf } = require('../../apps/bcs_youtube/next_pick');

const v = (id, title, channel) => ({ id, title, channel });
const ids = (x) => x && x.id;

// what counts as music, K-pop, which script
assert.ok(isMusic(v('a', "BLACKPINK - 'Pink Venom' M/V", 'BLACKPINK')));
assert.ok(isMusic(v('a', 'Song title', 'Taylor Swift - Topic')));
assert.ok(isMusic(v('a', '周杰倫【告白氣球】Official MV', 'JVR Music')));
assert.ok(!isMusic(v('a', 'How to change a tyre', 'Car Tips')));
assert.ok(isKpop(v('a', "IVE 'I AM' MV", 'starshipTV')));
assert.ok(isKpop(v('a', '아이유 노래', 'some channel')));
assert.ok(!isKpop(v('a', '周杰倫 Official MV', 'JVR Music')));
assert.strictEqual(scriptOf('뉴진스'), 'ko');
assert.strictEqual(scriptOf('あいみょん'), 'ja');
assert.strictEqual(scriptOf('周杰倫'), 'zh');
assert.strictEqual(scriptOf('Hello'), 'lat');
console.log('ok   next_pick: music, K-pop and script told');

// a K-pop MV: another K-pop MV - another artist welcome - not YouTube's first (news) or C-pop
const kpop = [v('NEWS', 'Evening news', 'News 24'), v('CPOP', '周杰倫 Jay Chou【最偉大的作品】Official MV', 'JVR Music'),
    v('IVE', "IVE 아이브 'I AM' MV", 'starshipTV'), v('NJ2', "NewJeans 'OMG' Official MV", 'HYBE LABELS')];
const nj = { title: "NewJeans (뉴진스) 'Super Shy' Official MV", channel: 'HYBE LABELS' };
assert.ok(['IVE', 'NJ2'].indexOf(ids(pickNext(nj, kpop, ''))) >= 0, 'K-pop after K-pop: ' + ids(pickNext(nj, kpop, '')));
// K-pop titled only in English, on a label's channel: still K-pop
assert.strictEqual(ids(pickNext({ title: "BLACKPINK - 'Pink Venom' M/V", channel: 'BLACKPINK' },
    [v('NEWS', 'Evening news', 'News'), v('CPOP', '周杰倫 Official MV', 'JVR Music'), v('TWICE', "TWICE 'FANCY' M/V", 'JYP Entertainment')], '')), 'TWICE', 'K-pop by its label');
// a C-pop MV: C-pop before K-pop and the news
assert.strictEqual(ids(pickNext({ title: '周杰倫【告白氣球】Official MV', channel: 'JVR Music' },
    [v('NEWS', 'Evening news', 'News'), v('KP', "IVE 'I AM' MV", 'starshipTV'), v('CP2', '林俊傑【她說】Official MV', 'JJ Lin')], '')), 'CP2', 'C-pop after C-pop');
// a western song: a music video before a talk show
assert.strictEqual(ids(pickNext({ title: 'Ed Sheeran - Shape of You (Official Music Video)', channel: 'Ed Sheeran' },
    [v('TALK', 'Late night interview', 'Talk Show'), v('SONG', 'Dua Lipa - Levitating (Official Music Video)', 'Dua Lipa')], '')), 'SONG', 'a song after a song');
// the same pick every time (no chance)
for (let i = 0; i < 20; i++) assert.strictEqual(ids(pickNext(nj, kpop, '')), ids(pickNext(nj, kpop, '')));
console.log('ok   next_pick: music follows music of its kind (K-pop, C-pop, western), the same pick every time');

// not music: a search match among the first five, then the same channel, else YouTube's first
const car = { title: 'BMW G30 retrofit part 1', channel: 'BCS' };
assert.strictEqual(ids(pickNext(car, [v('X', 'Cooking pasta', 'Chef'), v('P2', 'BMW G30 retrofit part 2', 'BCS')], 'g30 retrofit')), 'P2', 'search match');
assert.strictEqual(ids(pickNext(car, [v('X', 'Cooking pasta', 'Chef'), v('P2', 'Part 2', 'BCS')], '')), 'P2', 'the same channel');
assert.strictEqual(ids(pickNext(car, [v('X', 'Cooking pasta', 'Chef'), v('Y', 'Gardening', 'Garden')], '')), 'X', "YouTube's first");
assert.strictEqual(pickNext(car, [], ''), null, 'nothing to pick');
console.log('ok   next_pick: other videos - a search match, the same channel, else YouTube\'s first');
console.log('next_pick: all ok');
