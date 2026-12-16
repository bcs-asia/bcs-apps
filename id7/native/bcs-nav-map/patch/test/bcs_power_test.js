// SPDX-License-Identifier: GPL-3.0-or-later
// BCS NAV 1.3.3: BCS NAV turned off and on (patchd.js bcsPower): its services stopped and disabled, cluster-render
// (other developers' themes draw with it) enabled again; the choice kept; on, the reverse.
'use strict';
var assert = require('assert');
var cp = require('child_process');
var fs = require('fs');
var os = require('os');
var path = require('path');
var d = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-power-'));
var render = path.join(d, 'cluster-render'), units = path.join(d, 'units'), flag = path.join(d, 'power-off'), log = path.join(d, 'systemctl.log');
fs.mkdirSync(render);
fs.mkdirSync(units);
['cluster-render.service', 'cluster-render.socket', 'other.service'].forEach(function (n) { fs.writeFileSync(path.join(units, n), ''); });
var sc = path.join(d, 'systemctl');
fs.writeFileSync(sc, '#!/bin/sh\necho "$@" >> ' + JSON.stringify(log) + '\n');
fs.chmodSync(sc, 0o755);
var env = Object.assign({}, process.env, { BCS_FOREIGN_RENDER: render, BCS_FOREIGN_UNITS: units, BCS_SYSTEMCTL: sc, BCS_POWER_OFF: flag,
    BCS_FOREIGN_MAP: path.join(d, 'none'), BCS_FOREIGN_JAP: path.join(d, 'none2') });
function power(onOff) {
    fs.writeFileSync(log, '');
    var r = cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'patchd.js'), 'bcs-power', onOff], { env: env, encoding: 'utf8', timeout: 60000 });
    assert.strictEqual(r.status, 0, r.stderr);
    return fs.readFileSync(log, 'utf8').trim().split('\n');
}
var off = power('off');
assert.ok(fs.existsSync(flag), 'off kept');
assert.ok(/^disable --now bcs-nav-render\.socket bcs-nav-render\.service bcs-nav-d\.service bcs-nav-guide\.service bcs-nav-map\.socket bcs-nav-map\.service bcs-nav-map-boot\.service bcs-nav-map-aa-boot\.service bcs-nav-map-hudguide\.service bcs-nav-map-speedd\.service$/.test(off[0]), 'ours stopped and disabled: ' + off[0]);
assert.ok(off.join(' ').indexOf('patchd') < 0, 'patchd left running (it turns it back on)');
assert.strictEqual(off[1].split(' ').slice(0, 2).join(' '), 'enable --now', 'cluster-render back');
assert.deepStrictEqual(off[1].split(' ').slice(2).sort(), ['cluster-render.service', 'cluster-render.socket'], 'only cluster-render\'s');
console.log('ok   off: BCS NAV\'s services stopped and disabled, cluster-render enabled and started, the choice kept');
var on = power('on');
assert.ok(!fs.existsSync(flag), 'on kept');
assert.ok(/^disable --now cluster-render/.test(on[0]), 'cluster-render off again: ' + on[0]);
assert.ok(/^enable bcs-nav-render\.socket/.test(on[1]) && /^start bcs-nav-render\.socket .*bcs-nav-d\.service$/.test(on[2]), 'ours enabled and started');
console.log('ok   on: cluster-render off again, BCS NAV\'s services enabled and started');
fs.rmSync(path.join(render), { recursive: true });
power('off');
assert.strictEqual(fs.readFileSync(log, 'utf8').trim().split('\n').length, 1, 'no cluster-render installed: nothing of it touched');
console.log('ok   off with no cluster-render: only ours');
