// node worker/bcs-logs/test/test.mjs: the Worker against a fake GitHub API (no network)
import assert from 'node:assert';
import { handle, parseReport, makeCode } from '../src/index.js';

const calls = [];
globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body && JSON.parse(init.body), auth: init.headers.authorization });
    return new Response(JSON.stringify({ ok: true }), { status: 201 });
};
const kv = new Map();
const env = { GITHUB_TOKEN: 'tok', LOGS_REPO: 'bcs-asia/bcs-logs', RATE_MAX: '2',
    RATE: { get: async (k) => kv.get(k) || null, put: async (k, v) => { kv.set(k, v); } } };
const report = { app: '1.0.2', service: '0.5.12', os: 'PRETTY_NAME="MGU 22-07"\nVERSION_ID=1', log: 'line 1\nline 2 ```x```\n' };
const post = (body, e = env, ip = '1.2.3.4') => handle(new Request('https://bcs-logs.bcs-asia.workers.dev/v1/report',
    { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'cf-connecting-ip': ip } }), e);

let r = await post(report);
assert.strictEqual(r.status, 200);
const { id } = await r.json();
assert.match(id, /^[A-Za-z0-9]{4,16}$/, 'the car accepts the code');
assert.strictEqual(calls.length, 2);
assert.strictEqual(calls[0].method, 'PUT');
assert.match(calls[0].url, new RegExp('/repos/bcs-asia/bcs-logs/contents/reports/\\d{4}-\\d{2}/' + id + '\\.txt$'));
const file = Buffer.from(calls[0].body.content, 'base64').toString();
assert.ok(file.includes('line 2') && file.includes('MGU 22-07') && file.includes(id));
assert.strictEqual(calls[1].method, 'POST');
assert.ok(calls[1].body.title.includes(id) && calls[1].body.title.includes('MGU 22-07'));
assert.ok(!calls[1].body.body.includes('```x```'), 'fences in the log cannot break the issue');
assert.strictEqual(calls[0].auth, 'Bearer tok');
console.log('ok   a report is filed as a file and an issue, the car gets its code');

r = await post(report); assert.strictEqual(r.status, 200);
r = await post(report); assert.strictEqual(r.status, 429, 'third in the hour from one car: busy');
r = await post(report, env, '5.6.7.8'); assert.strictEqual(r.status, 200, 'another car is not limited');
console.log('ok   rate limit per car');

for (const bad of ['nope', [], { app: '1', service: 'x', log: 'a' }, { app: '1', service: '1', log: '' },
    { app: '1', service: '1', log: 'x'.repeat(300 * 1024) }]) {
    const s = (await post(bad, env, '9.9.9.' + Math.floor(Math.random() * 200))).status;
    assert.ok(s === 400 || s === 413, 'refused: ' + JSON.stringify(bad).slice(0, 40));
}
console.log('ok   anything that is not a report is refused');

assert.strictEqual((await post(report, { ...env, LOGS_CLOSED: '1' })).status, 410);
assert.strictEqual((await post(report, { ...env, GITHUB_TOKEN: '' })).status, 410, 'no token: closed, not a crash');
console.log('ok   closed');

globalThis.fetch = async () => new Response('no', { status: 500 });
assert.strictEqual((await post(report, env, '7.7.7.7')).status, 502, 'GitHub down: failed');
assert.strictEqual((await handle(new Request('https://x/v1/report'), env)).status, 405);
assert.strictEqual((await handle(new Request('https://x/other'), env)).status, 404);
assert.ok(parseReport(JSON.stringify(report)));
assert.strictEqual(makeCode(new Uint8Array(8)).length, 8);
console.log('ok   errors\nbcs-logs: all ok');
