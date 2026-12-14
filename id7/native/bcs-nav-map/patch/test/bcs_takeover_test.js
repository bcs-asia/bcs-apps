// SPDX-License-Identifier: GPL-3.0-or-later
// BCS takeover: bcs-nav-map's install step turns off Robert Nisipeanu's Maps on cluster and renderer if still there.
'use strict';
var assert = require('assert');
var cp = require('child_process');
var fs = require('fs');
var os = require('os');
var path = require('path');
var d = fs.mkdtempSync(path.join(os.tmpdir(), 'bcs-takeover-'));
var map = path.join(d, 'woc'), render = path.join(d, 'cr'), units = path.join(d, 'units');
fs.mkdirSync(path.join(map, 'current'), { recursive: true });
fs.mkdirSync(units);
fs.writeFileSync(path.join(map, 'current', 'patchd.js'), "require('fs').writeFileSync(" + JSON.stringify(path.join(d, 'deactivated')) + ", process.argv[2]); console.log('{}');");
['woc.service', 'woc-patchd.service', 'woc.socket', 'cr.service', 'cr.socket', 'other.service', 'crx.service'].forEach(function (n) { fs.writeFileSync(path.join(units, n), ''); });
var sc = path.join(d, 'systemctl');
fs.writeFileSync(sc, '#!/bin/sh\necho "$@" > ' + JSON.stringify(path.join(d, 'systemctl.args')) + '\n');
fs.chmodSync(sc, 0o755);
var env = Object.assign({}, process.env, { BCS_FOREIGN_MAP: map, BCS_FOREIGN_RENDER: render, BCS_FOREIGN_UNITS: units, BCS_SYSTEMCTL: sc });
cp.spawnSync(process.execPath, [path.join(__dirname, '..', 'patchd.js'), 'activate'], { env: env, encoding: 'utf8', timeout: 120000 });
assert.strictEqual(fs.readFileSync(path.join(d, 'deactivated'), 'utf8'), 'deactivate', 'its own deactivate ran (CarPlay / Android Auto back as they ship)');
var args = fs.readFileSync(path.join(d, 'systemctl.args'), 'utf8').trim().split(' ');
assert.deepStrictEqual(args.slice(0, 2), ['disable', '--now']);
assert.deepStrictEqual(args.slice(2).sort(), ['cr.service', 'cr.socket', 'woc-patchd.service', 'woc.service', 'woc.socket'], 'its units and the renderer\'s, nothing else');
console.log('ok   takeover: Maps on cluster deactivated, its and its renderer\'s services stopped and disabled');
