// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
/* English words for waze_cluster_control.js (from BCS Cluster Map's app, Robert Nisipeanu, GPL): t('Status: {0}', x) with {n} filled in.
 * BCS CLUSTER is in English for now; a translation is a table here. */
function t(key) {
    const args = Array.prototype.slice.call(arguments, 1);
    return !args.length ? key : String(key).replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[i]) : m));
}
module.exports = { t };
