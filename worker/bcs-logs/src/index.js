// SPDX-License-Identifier: GPL-3.0-or-later
// bcs-logs: BCS's log relay for BCS YouTube (bcs-youtube-d send_logs).
//
// The car posts POST /v1/report {app, service, os, log} (already redacted on the car: no account, titles or video ids).
// This Worker checks it, keeps the full log as a file in the PRIVATE repo bcs-asia/bcs-logs
// (reports/YYYY-MM/<id>.txt) and opens an issue there, then answers {"id": "<code>"}; the car shows the code so the
// customer can quote it. The GitHub token lives only here, as a Worker secret, never on a car.
//
// Answers the car understands: 200 {"id"} sent, 410 closed (LOGS_CLOSED=1), 429 busy (rate limit), anything else failed.
//
// Secrets / vars (wrangler.toml, `wrangler secret put GITHUB_TOKEN`):
//   GITHUB_TOKEN  fine-grained token: repository bcs-asia/bcs-logs only; Contents read/write, Issues read/write
//   LOGS_REPO     default bcs-asia/bcs-logs
//   LOGS_CLOSED   "1" stops accepting reports (cars show "Log reporting is closed for now")
//   RATE          optional KV namespace binding: at most RATE_MAX reports per car IP per hour (default 5)

const MAX_BODY = 260 * 1024;              // the car caps its log at 200 kB and os at 2 kB; JSON quoting adds a little
const MAX_LOG = 210 * 1024;
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: read out over the phone

function json(status, obj) {
    return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}

export function makeCode(rand = crypto.getRandomValues(new Uint8Array(8))) {
    let s = '';
    for (const b of rand) s += CODE_ABC[b % CODE_ABC.length];
    return s;
}

// what the car sent, checked: null when it is not a report
export function parseReport(text) {
    let b;
    try { b = JSON.parse(text); } catch (e) { return null; }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    const app = String(b.app || ''), service = String(b.service || '');
    if (!/^[\w.]{1,16}$/.test(app) || !/^[\d.]{1,12}$/.test(service)) return null;
    if (typeof b.log !== 'string' || !b.log.length || b.log.length > MAX_LOG) return null;
    const os = typeof b.os === 'string' ? b.os.slice(0, 2048) : '';
    return { app, service, os, log: b.log };
}

// the head unit's model line from os-release (nothing else of it goes into the issue title)
function osShort(os) {
    const m = /^(?:PRETTY_NAME|VERSION)=["']?([^"'\n]{1,60})/m.exec(os);
    return m ? m[1] : 'unknown OS';
}

async function gh(env, method, path, body) {
    const r = await fetch('https://api.github.com' + path, {
        method,
        headers: {
            authorization: 'Bearer ' + env.GITHUB_TOKEN,
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            'user-agent': 'bcs-logs-worker',
            'content-type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error('github ' + method + ' ' + path + ' ' + r.status);
    return r.json();
}

function b64(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

async function limited(env, ip) {
    if (!env.RATE || !ip) return false;
    const max = Number(env.RATE_MAX || 5);
    const key = 'r:' + ip + ':' + Math.floor(Date.now() / 3600000);
    const n = Number((await env.RATE.get(key)) || 0);
    if (n >= max) return true;
    await env.RATE.put(key, String(n + 1), { expirationTtl: 3700 });
    return false;
}

export async function handle(request, env, now = new Date()) {
    const url = new URL(request.url);
    if (url.pathname === '/' && request.method === 'GET') return new Response('bcs-logs ok\n');
    if (url.pathname !== '/v1/report') return json(404, { error: 'not found' });
    if (request.method !== 'POST') return json(405, { error: 'POST only' });
    if (env.LOGS_CLOSED === '1' || !env.GITHUB_TOKEN) return json(410, { error: 'closed' });
    const len = Number(request.headers.get('content-length') || 0);
    if (len > MAX_BODY) return json(413, { error: 'too large' });
    const text = await request.text();
    if (text.length > MAX_BODY) return json(413, { error: 'too large' });
    const rep = parseReport(text);
    if (!rep) return json(400, { error: 'not a report' });
    if (await limited(env, request.headers.get('cf-connecting-ip'))) return json(429, { error: 'busy' });

    const repo = env.LOGS_REPO || 'bcs-asia/bcs-logs';
    const id = makeCode();
    const month = now.toISOString().slice(0, 7);
    const file = 'reports/' + month + '/' + id + '.txt';
    const country = (request.cf && request.cf.country) || '';
    const head = ['BCS YouTube log report ' + id, 'received ' + now.toISOString() + (country ? ' from ' + country : ''),
        'app ' + rep.app + ', service bcs-youtube-d ' + rep.service, '--- os-release', rep.os, ''].join('\n');
    try {
        await gh(env, 'PUT', '/repos/' + repo + '/contents/' + file,
            { message: 'log report ' + id, content: b64(head + rep.log + '\n') });
        const tail = rep.log.split('\n').slice(-40).join('\n');
        await gh(env, 'POST', '/repos/' + repo + '/issues', {
            title: 'Log ' + id + ' - app ' + rep.app + ' / service ' + rep.service + ' / ' + osShort(rep.os),
            body: 'Report code **' + id + '** (the customer sees this code on the car).\n\n' +
                'Full log: [`' + file + '`](../blob/HEAD/' + file + ')\n\n' +
                'Received ' + now.toISOString() + (country ? ' from ' + country : '') + '\n\n' +
                '<details><summary>Last 40 lines</summary>\n\n```\n' + tail.replace(/```/g, "'''") + '\n```\n</details>\n',
            labels: ['log-report', 'app-' + rep.app],
        });
    } catch (e) {
        console.log('bcs-logs: ' + e.message);
        return json(502, { error: 'store failed' });
    }
    return json(200, { id });
}

export default { fetch: (request, env) => handle(request, env) };
