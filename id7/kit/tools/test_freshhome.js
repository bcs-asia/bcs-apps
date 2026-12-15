'use strict';
// BCS: Home's pull to refresh shows new videos first (yt.js Model._freshHome). node kit/tools/test_freshhome.js
const assert = require('assert');
const { Model } = require('../../apps/bcs_youtube/yt');

const sent = [];
const m = new Model((o) => { sent.push(o); return true; });
m.auth = { state: 'signed_in' };
m.caps = ['feedmore'];
const vid = (n) => ({ id: 'VID' + String(n).padStart(8, '0'), title: 'Video ' + n, channel: 'Chan' });
const answer = (items, shelves, more) => m.onMsg(Object.assign({ ev: 'feed', which: 'home', items, shelves }, more ? { more: true } : {}));
const ids = (a) => a.map((x) => x.id);

// first load: Home as YouTube gives it; everything on it is now seen
m.feed('home');
assert.deepStrictEqual(sent.pop(), { cmd: 'feed', which: 'home' });
const first = [1, 2, 3, 4, 5, 6].map(vid);
answer(first, [{ title: 'A', items: first.slice(0, 3) }, { title: 'B', items: first.slice(3) }]);
assert.deepStrictEqual(ids(m.feeds.home.items), ids(first));

// a pull to refresh: the next page (cap feedmore); new videos first, seen ones to the back, shelves of seen ones gone
m.feed('home', true);
assert.deepStrictEqual(sent.pop(), { cmd: 'feed', which: 'home', more: true });
const mixed = [1, 7, 2, 8, 9, 10, 11, 12, 13, 14, 3].map(vid);
answer(mixed, [{ title: 'Old', items: [1, 2, 3].map(vid) }, { title: 'New', items: [7, 8, 9, 10].map(vid) }, { title: 'Mixed', items: [4, 11, 12, 13].map(vid) }], true);
assert.deepStrictEqual(ids(m.feeds.home.items), ids([7, 8, 9, 10, 11, 12, 13, 14, 1, 2, 3].map(vid)), 'new first');
assert.deepStrictEqual(m.feeds.home.shelves.map((s) => [s.title, s.items.length]), [['New', 4], ['Mixed', 3]], 'seen shelf gone, seen tiles out');

// another refresh with too few new videos to fill Home: the few new on top, the rest kept
m.feed('home', true);
answer([1, 15, 2, 7].map(vid), [{ title: 'S', items: [1, 15, 2].map(vid) }], true);
assert.deepStrictEqual(ids(m.feeds.home.items), ids([15, 1, 2, 7].map(vid)));
assert.deepStrictEqual(m.feeds.home.shelves.map((s) => s.items.length), [3], 'shelves kept whole');

// a plain load (not a refresh, e.g. opening Home) is shown as YouTube gives it
m.feed('home');
answer([1, 2, 16].map(vid), null);
assert.deepStrictEqual(ids(m.feeds.home.items), ids([1, 2, 16].map(vid)));
// the seen list is capped
for (let r = 0; r < 30; r++) { m.feed('home', true); answer(Array.from({ length: 30 }, (_, k) => vid(1000 + r * 30 + k)), null, true); }
assert.ok(m.homeSeen.length <= 600, m.homeSeen.length);
console.log('ok test_freshhome');
