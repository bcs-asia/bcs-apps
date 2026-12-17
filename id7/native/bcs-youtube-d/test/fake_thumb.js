#!/usr/bin/env node
'use strict';
// stands in for thumb.js in test_ytd.js: argv = [log, id]. Ids starting Z fail, H hang, S give a short answer.
const fs = require('fs');
const log = process.argv[2], id = process.argv[3];
if (id === '--many') {   // a record an id: id, u32 length, the bytes (0: none); H: never answers
    const ids = process.argv.slice(4);
    fs.appendFileSync(log, JSON.stringify({ many: ids }) + '\n');
    ids.forEach((x) => {
        const h = Buffer.alloc(15), n = x[0] === 'Z' ? 0 : 230400;
        if (x[0] === 'H') return;
        h.write(x, 0, 'latin1'); h.writeUInt32BE(n, 11);
        if (!n) process.stderr.write('thumb ' + x + ': http 404\n');
        process.stdout.write(Buffer.concat([h, Buffer.alloc(n, x.charCodeAt(10))]));
    });
    return;
}
fs.appendFileSync(log, JSON.stringify({ id: id, env: Object.keys(process.env), cwd: process.cwd() }) + '\n');
if (id[0] === 'Z') { process.stderr.write('no thumbnail\n'); process.exit(1); }
if (id[0] === 'H') setInterval(() => {}, 1000);
else process.stdout.write(Buffer.alloc(id[0] === 'S' ? 1000 : 230400, 9));
