// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS NAV 1.8.34: the left speed and the right side before the app is there.
 *
 * Their values come from the BCS NAV app, and the head unit starts apps last, after its own screens: long after our services.
 * Until then full size had its map and empty sides. This small program reads the same signals with the app's own code (app/right.js,
 * app/model.js, packed from apps/bcs_nav) from the start on and tells bcs-nav-d in the app's own words ("vitals", "art"), marked early.
 * Once the app's values are there bcs-nav-d says so (status app 1) and this ends: its memory is free for the rest of the drive.
 *
 * bcs-nav-map's speed service (speedd.js, user hmi_5000, which the car answers) starts it as its child, so no unit of its own ends
 * (recmgr watches those). It only listens to the car, never sends. The page is the one shown last; the BC button steps on once the app is there.
 */
const fs = require('fs');
const net = require('net');

const SOCK = process.env.BCS_CLUSTER_SOCK || '/run/bcs-nav-d/ctl.sock';
const IFACES = process.env.BCS_IFACES || '/etc/oap/someip/someip-interfaces.json';
const SOMEIP = process.env.BCS_SOMEIP || '/usr/lib/someip.node';
const SCHEMA = process.env.BCS_SCHEMA || '/var/opt/bcs-nav-map/current/pmg_schema.js';
const LIVE_MS = Number(process.env.BCS_EARLY_MS) || 300000;   // no app by then: something else is wrong
const log = (m) => console.log('early: ' + m);

/* the kit's signals.js for a program that is no app: the interfaces from the unit's own catalog; one native call at a time, each from
 * a fresh tick (its note: the binding locks up otherwise). Only what the app listens to is kept of the catalog */
function signalsOf(someip, all, convert) {
    let chain = Promise.resolve();
    const tick = (fn) => {
        const run = () => new Promise((res, rej) => setImmediate(() => { try { Promise.resolve(fn()).then(res, rej); } catch (e) { rej(e); } }));
        const p = chain.then(run, run);
        chain = p.catch(() => {});
        return p;
    };
    const kept = {};
    const loadConfig = (iface) => kept[iface] || (kept[iface] = convert(all, iface));
    const watch = (iface, instance, handlers, l, opts) => {
        const res = { iface: iface, available: false, error: null };
        let cfg;
        try { cfg = loadConfig(iface); } catch (e) { res.error = 'not in this unit'; return Promise.resolve(res); }
        const names = Object.keys(cfg.instances || {}), at = names.indexOf(String(instance)) >= 0 || !names.length ? String(instance) : names[0];
        const fields = Object.keys(handlers).filter((f) => (cfg.fields && cfg.fields[f]) || (cfg.events && cfg.events[f]));
        const give = (f, v) => { try { handlers[f](v); } catch (e) { log(f + ': ' + e.message); } };
        let p = null;
        const fetchAll = () => fields.forEach((f) => {
            if (cfg.fields && cfg.fields[f] && cfg.fields[f].getter) try { p.getValue(f, 3000).then((v) => give(f, v)).catch(() => {}); } catch (e) { /* the next */ }
        });
        return tick(() => someip.buildProxy(cfg, at).then((x) => x.init().then(() => x))).then((x) => {
            p = x;
            return tick(() => { try { return p.subscribeToAvailability((a) => { res.available = !!a; if (a) setImmediate(fetchAll); }); } catch (e) { return null; } });
        }).then(() => fields.reduce((q, f) => q.then(() => tick(() => p.subscribe({ name: f, onReceive: (v) => give(f, v) })).catch(() => {})), Promise.resolve())).then(() => {
            if (p.isAvailable && p.isAvailable()) { res.available = true; fetchAll(); }
            if (opts && opts.pollMs) setInterval(() => { if (res.available) setImmediate(fetchAll); }, opts.pollMs);
            return res;
        }).catch((e) => { res.error = String(e); return res; });
    };
    return { watch: watch, loadConfig: loadConfig };
}

function start(o) {
    const M = require(o.app + '/model.js'), { Right } = require(o.app + '/right.js');
    let sock = null, st = null, right = null, kmh = null, sent = '', sentAt = 0, soon = null, ended = false;
    const say = (m) => { if (!sock || !st) return false; try { sock.write(JSON.stringify(Object.assign({ early: true }, m)) + '\n'); return true; } catch (e) { return false; } };
    const live = () => !!st && st.full === 'live' && !st.quiet;
    const end = (why) => { if (ended) return; ended = true; log(why); if (sock) sock.destroy(); o.end(); };
    const tell = () => {
        soon = null;
        if (ended || !right || kmh === null || !live()) return;   // (no speed read yet: nothing rather than "--")
        const side = st.side || {}, unit = side.unit === 'mph' ? 'mph' : 'km/h', t = Date.now();
        const v = { kmh: M.dashSpeed(kmh, unit), unit: unit, max: side.max, gear: right.gearNow(), mode: right.mode, right: right.now(t) }, j = JSON.stringify(v);
        if (j !== sent || t - sentAt >= 2000) { if (say(Object.assign({ cmd: 'vitals' }, v))) { sent = j; sentAt = t; } }
    };
    const now = () => { if (!soon) soon = setTimeout(tell, Math.max(0, 50 - (Date.now() - sentAt))); };
    const begin = () => {
        const side = st.side || {};
        // the speed first: the calls go one after another
        o.signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
            statusCarSpeed2: (v) => { const k = v && v.speedVehicleCentreOfGravity; if (typeof k === 'number' && k >= 0 && k !== 65535) { if (kmh === null) log('speed after ' + Math.round(process.uptime()) + ' s'); kmh = k * 0.015625; now(); } },
        }, null, { pollMs: 2000 });
        right = new Right({ signals: o.signals }, null, null, { active: live, onArt: (a) => say(Object.assign({ cmd: 'art' }, a)), onReading: now });
        right.next = () => {};   // the page is the app's to change
        if (M.CHOICES.right_page.some((c) => c[0] === side.page)) right.page = side.page;
        right.hpMax = side.pm > 0 ? side.pm : 0;
        o.timer = setInterval(tell, 250);
    };
    const open = () => {
        if (ended) return;
        const s = net.connect(o.sock);
        let buf = '';
        sock = s;
        s.setEncoding('utf8');
        s.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i);
                buf = buf.slice(i + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (!m || m.ev !== 'status') continue;
                st = m;
                if (st.app === 1) return end('the app is there');
                if (st.app === undefined) return end('an older bcs-nav-d');
                if (!right) begin();
            }
        });
        s.on('error', () => {});
        s.on('close', () => { if (sock === s) { sock = null; st = null; if (right) right.resend(); } if (!ended) setTimeout(open, 500); });
    };
    open();
    setTimeout(() => end('no app after ' + Math.round(o.liveMs / 1000) + ' s'), o.liveMs);
}

if (require.main === module) {
    process.on('uncaughtException', (e) => { log(e && e.stack || String(e)); process.exit(1); });
    process.on('disconnect', () => process.exit(0));
    try {
        start({ app: './app', sock: SOCK, liveMs: LIVE_MS, end: () => process.exit(0),
            signals: signalsOf(require(SOMEIP), JSON.parse(fs.readFileSync(IFACES, 'utf8')), require(SCHEMA)) });
    } catch (e) { log('not possible here: ' + e.message); process.exit(0); }
}

module.exports = { signalsOf, start };
