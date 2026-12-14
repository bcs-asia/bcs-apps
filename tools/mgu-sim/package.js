'use strict';
/**
 * package.js - BCS MGU Simulator: an app package (what the Store installs: .mgu, .tgz, or an iDrive 8 source
 * package) unpacked into a stage the app host runs: <stage>/source/javascript/{app.js, kit/...}.
 *
 *   const st = importPackage(buffer, dir)  -> { stage, spec, hmi, id, version, title }
 *
 * Packages inside packages (an .mgu holds the app's .tgz) are unpacked too. An app runs in the simulator when it
 * is built on the MGU app kit (JustAnotherPU's, which BCS TUBE, RideTube and the mgu-apps tools use): it has
 * javascript/kit/app-spec.json. An app on another framework (the Store itself, apps calling BMW's oap-sdk RHMI
 * directly) needs the car's SDK: refused with a message saying so.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/** tar entries of a buffer (gzip'd or not): [{ name, type, data }] */
function untar(buf) {
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
    const out = [];
    let off = 0, longName = null, pax = null;
    const str = (b, s, n) => { const x = b.slice(s, s + n); const z = x.indexOf(0); return x.slice(0, z < 0 ? n : z).toString('utf8'); };
    while (off + 512 <= buf.length) {
        const h = buf.slice(off, off + 512);
        if (h.every((x) => x === 0)) break;
        let name = str(h, 0, 100);
        const size = parseInt(str(h, 124, 12).trim() || '0', 8) || 0;
        const type = String.fromCharCode(h[156] || 48);
        const prefix = str(h, 345, 155);
        if (prefix && h.slice(257, 262).toString() === 'ustar') name = prefix + '/' + name;
        const data = buf.slice(off + 512, off + 512 + size);
        off += 512 + Math.ceil(size / 512) * 512;
        if (type === 'L') { longName = str(data, 0, data.length); continue; }
        if (type === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(data.toString('utf8')); pax = m ? m[1] : null; continue; }
        if (type === 'g') continue;
        if (pax) { name = pax; pax = null; } else if (longName) { name = longName; longName = null; }
        out.push({ name, type, data });
    }
    return out;
}

const isArchive = (n, d) => /\.(tgz|tar\.gz|tar|mgu)$/i.test(n) && d.length > 512;

/** every file, nested archives unpacked under <archive name>.d/ */
function flatten(entries, base, depth) {
    const files = [];
    for (const e of entries) {
        if (e.type !== '0' && e.type !== '\0' && e.type !== '7') continue;
        const name = path.posix.normalize(base + e.name).replace(/^(\.\.\/)+/, '');
        files.push({ name, data: e.data });
        if (depth < 3 && isArchive(e.name, e.data)) {
            try { files.push(...flatten(untar(e.data), name + '.d/', depth + 1)); } catch (err) { /* not an archive after all */ }
        }
    }
    return files;
}

function importPackage(buf, dir, name) {
    let entries;
    try { entries = untar(buf); } catch (e) { throw new Error('not a .tgz / .mgu package (' + e.message + ')'); }
    const files = flatten(entries, '', 0);
    const specs = files.filter((f) => /(^|\/)kit\/app-spec\.json$/.test(f.name));
    if (!specs.length) {
        const ids = files.filter((f) => /(^|\/)(mgu-app|component)\.json$/.test(f.name));
        throw new Error((name || 'This package') + ' is not built on the MGU app kit (no kit/app-spec.json)' +
            (ids.length ? ' - it is a tool/service or an app on another framework, which needs the car itself' : '') + '.');
    }
    // the app's javascript root: the folder over kit/
    const specFile = specs[0];
    const root = specFile.name.replace(/kit\/app-spec\.json$/, '');
    const spec = JSON.parse(specFile.data.toString('utf8'));
    fs.rmSync(dir, { recursive: true, force: true });
    const js = path.join(dir, 'source', 'javascript');
    for (const f of files) {
        if (!f.name.startsWith(root)) continue;
        const rel = f.name.slice(root.length);
        if (!rel || rel.endsWith('/')) continue;
        const to = path.join(js, rel);
        if (!to.startsWith(js + path.sep)) continue;           // (no paths out of the stage)
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, f.data);
    }
    // an iDrive 8 source package has app/main.js where a built stage has javascript/app.js
    if (!fs.existsSync(path.join(js, 'app.js'))) {
        const entry = ['main.js', 'index.js'].find((n) => fs.existsSync(path.join(js, n)));
        if (!entry) throw new Error('no app.js or main.js next to the kit');
        fs.writeFileSync(path.join(js, 'app.js'), "'use strict';\nrequire('./" + entry + "');\n");
    }
    // the BMW SDK is the car's: a placeholder so a stray require of it loads
    const sdk = path.join(js, 'node_modules', 'oap-sdk');
    if (!fs.existsSync(path.join(sdk, 'index.js'))) {
        fs.mkdirSync(sdk, { recursive: true });
        fs.writeFileSync(path.join(sdk, 'index.js'), 'module.exports = {}; // BCS MGU Simulator placeholder\n');
        fs.writeFileSync(path.join(sdk, 'package.json'), '{"name":"oap-sdk","version":"0.0.0-sim"}\n');
    }
    return { stage: dir, spec, hmi: spec.hmi === 'ID8' ? 'ID8' : 'ID7', id: spec.id, version: spec.version, title: spec.title };
}

module.exports = { importPackage, untar };
