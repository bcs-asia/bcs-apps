// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * DEV (1.13.0): the car's belt signals, live, for a photo with the belt open and one with it closed (Use > Doors and belts). Which signal it is, is not known: the owner's photo
 * of 2026-12-25 shows a type, dasstypes.DASSTypes.StatusBeltContactSeatOccupying, not the signal that carries it. So the head unit's own catalogue is asked which signals have a
 * belt's type or name in them, however deep, and those are listened to, only while the page is open. Only reads: subscribe and getValue, nothing is sent, no method is called.
 * An interface the app's manifest does not name may not answer this app: the page then says so, with its name, which is what the manifest needs.
 * No seat gets a colour from any of this (data.js belts stays null).
 */
const fs = require('fs');
const convert = require('./someip_schema');
const FILE = process.env.BCS_SOMEIP_DB || '/etc/oap/someip/someip-interfaces.json', MAX = 24 * 1048576;
const BEST = /beltcontact|seatbeltreminder/i, BELT = /belt|buckle|gurt|anschnall|sitzbeleg|seat_?occup|occupying/i, NOT = /conveyor|timing_?belt|heat|massage|lordos/i;
/* and the turbo's pressure (1.13.2), for M SPORT's page of gauges: no signal of it is known either */
const BOOST = /boost|ladedruck|ladeluft|charge_?(air|pressure)|chargingpressure|turbo|aufladung/i;
/* and the brake's pedal or lamps (1.34.0), for POCKET RACER's brake lights: which signal it is, is not known */
const BRAKE = /brak(e|ing)|brems|stop_?(lamp|light)|pedal/i;
const POLL_MS = 1000, WAIT_MS = 4000, IFACES = 8, FIELDS = 6, CUT = 230;

/* the catalogue -> [{ iface, cfg, inst, fields: [names], best }], the likeliest first */
function choose(db, want) {
    const dt = db.datatypes || {}, known = new Map(), hit = (n) => (want ? (want.test(n) ? 1 : 0) : NOT.test(n) ? 0 : BEST.test(n) ? 2 : BELT.test(n) ? 1 : 0);
    const deep = (name) => {         // 0 to 2: how much a type is about belts, by its own name, its members' and theirs
        if (!name) return 0;
        if (known.has(name)) return known.get(name);
        let v = hit(String(name)); known.set(name, v);
        const d = dt[name];
        if (d) { [d.extends, d.dataRef, d.valueDataRef].forEach((q) => { if (q) v = Math.max(v, deep(q)); }); (d.members || []).forEach((m) => { v = Math.max(v, hit(m.name || ''), deep(m.dataRef)); }); }
        known.set(name, v);
        return v;
    };
    const whole = (name, key, n) => { const i = db.interfaces[name]; return i ? Object.assign({}, i.extends && n < 20 ? whole(i.extends, key, n + 1) : {}, i[key]) : {}; };
    const out = [];
    Object.keys(db.interfaces || {}).forEach((name) => {
        const inst = Object.keys((db.instanceIDs || {})[name] || {}); if (!inst.length) return;
        const f = whole(name, 'fields', 0), rate = Object.keys(f).filter((n) => f[n].getter || f[n].notifier).map((n) => [n, Math.max(hit(n), deep(f[n].dataRef))]).filter((q) => q[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, FIELDS);
        if (!rate.length) return;
        const pick = {}; rate.forEach((q) => { pick[q[0]] = f[q[0]]; });
        out.push({ iface: name, inst: inst.slice(0, 2), fields: rate.map((q) => q[0]), best: rate[0][1], def: pick });
    });
    return out.sort((a, b) => b.best - a.best).slice(0, IFACES).map((q) => {
        const only = { datatypes: dt, instanceIDs: db.instanceIDs, interfaces: {} }; only.interfaces[q.iface] = Object.assign({}, db.interfaces[q.iface], { fields: q.def, methods: {}, events: {} });
        try { q.cfg = convert(only, q.iface); } catch (e) { q.err = String(e && e.message || e); }
        delete q.def; return q;
    });
}
/* a value in short: what speaks of belts or seats first */
function words(v) {
    const l = [], walk = (x, at) => { if (x && typeof x === 'object') Object.keys(x).forEach((k) => walk(x[k], at.concat(k))); else l.push([at.slice(-2).join('.'), String(x)]); };
    walk(v, []);
    return l.sort((a, b) => (BELT.test(b[0] + b[1]) ? 1 : 0) - (BELT.test(a[0] + a[1]) ? 1 : 0)).map((q) => (q[0] ? q[0] + '=' : '') + q[1]).join(' ').slice(0, CUT);
}

class BeltsLive {
    /* o: log, changed() (a new line to draw), someip (the native module; left out: the head unit's), file */
    constructor(o) { this.o = o; this.log = o.log; this.rows = []; this.say = ''; this.on = false; this.open = []; this.run = 0; this.timer = null; }
    _changed() { if (this.o.changed) this.o.changed(); }

    /* what: 'brake', or left out: belts and turbo */
    start(what) {
        this.stop();
        const run = ++this.run; this.on = true; this.rows = []; this.say = 'Reading the list of signals...';
        let someip = this.o.someip; if (!someip) try { someip = require('someip'); } catch (e) { someip = null; }
        const end = (t) => { if (run !== this.run) return; this.say = t; this.log.info('belts live: ' + t); this._changed(); }, file = this.o.file || FILE;
        fs.stat(file, (e, st) => {
            if (e || st.size > MAX) { end('the list of signals cannot be read: ' + (e ? e.code : st.size)); return; }
            fs.readFile(file, 'utf8', (e2, t) => {
                if (run !== this.run) return;
                let l; try { const db = JSON.parse(t), b = what === 'brake' ? choose(db, BRAKE) : choose(db), have = b.map((q) => q.iface); l = what === 'brake' ? b : b.concat(choose(db, BOOST).filter((q) => have.indexOf(q.iface) < 0).slice(0, 3)); } catch (x) { end('the list of signals is not understood: ' + (x && x.message)); return; }
                if (!l.length) { end(what === 'brake' ? 'no signal of this car has a brake or a pedal in it' : 'no signal of this car has a belt or a turbo in it'); return; }
                if (!someip) { end('the car\'s signals cannot be reached from here'); return; }
                end(l.reduce((n, q) => n + q.fields.length, 0) + (what === 'brake' ? ' signals of brakes and pedals. Standing: press and release the brake three times: what changes moves to the top' : ' signals of belts and turbo. Open and close the belt: what changes moves to the top'));
                this._all(run, someip, l);
            });
        });
    }
    /* one after the other, each from a fresh turn: the native module does not take two at a time (kit/signals.js) */
    _all(run, someip, l) {
        const next = (i) => { if (run !== this.run || i >= l.length) return Promise.resolve(); return this._one(run, someip, l[i]).then(() => new Promise((r) => setImmediate(r))).then(() => next(i + 1)); };
        next(0).catch((e) => this.log.warn('belts live: ' + e));
        this.timer = setInterval(() => this._ask(), POLL_MS); if (this.timer.unref) this.timer.unref();
    }
    _one(run, someip, q) {
        const short = q.iface.replace(/^de\.bmw\./, ''), rows = [];
        const row = (inst, f) => { const r = { name: short + (q.inst.length > 1 ? ' [' + inst + ']' : '') + '.' + f, text: '', was: '', n: 0, at: 0, state: 'asked' }; rows.push(r); this.rows.push(r); return r; };
        if (q.err) { row('', q.fields.join(', ')).state = 'not understood: ' + q.err; this._changed(); return Promise.resolve(); }
        const each = (inst) => {
            const mine = q.fields.map((f) => [f, row(inst, f)]), fail = (e) => { mine.forEach((m) => { if (!m[1].text) m[1].state = 'refused: ' + String(e && e.message || e).slice(0, 80); }); this.log.info('belts live: ' + short + ': ' + e); this._changed(); };
            const got = (r) => (v) => { if (run === this.run) this._got(r, v); };
            let p; try { p = Promise.resolve(someip.buildProxy(q.cfg, String(inst))); } catch (e) { p = Promise.reject(e); }
            const late = new Promise((r, no) => { const t = setTimeout(() => no(new Error('no answer')), WAIT_MS); if (t.unref) t.unref(); });
            return Promise.race([p.then((x) => Promise.resolve(x.init()).then(() => x)), late]).then((x) => {
                if (run !== this.run) { this._shut(x); return; }
                this.open.push({ x: x, mine: mine, got: got, cfg: q.cfg });
                mine.forEach((m) => { if (q.cfg.fields[m[0]].event) try { const s = x.subscribe({ name: m[0], onReceive: got(m[1]) }); if (s && s.catch) s.catch((e) => { m[1].state = 'refused: ' + String(e).slice(0, 80); }); } catch (e) { m[1].state = 'refused: ' + String(e).slice(0, 80); } });
            }).catch(fail);
        };
        return q.inst.reduce((a, inst) => a.then(() => each(inst)), Promise.resolve());
    }
    _ask() {
        this.open.forEach((o) => {
            let there = true; try { there = o.x.isAvailable ? !!o.x.isAvailable() : true; } catch (e) { /* asked all the same */ }
            o.mine.forEach((m) => {
                if (!there) { if (!m[1].text) m[1].state = 'the car does not offer it to this app'; return; }
                if (m[1].state === 'the car does not offer it to this app') m[1].state = 'asked';
                if (o.cfg.fields[m[0]].getter && !m[1].busy) { m[1].busy = true; const done = () => { m[1].busy = false; }; try { o.x.getValue(m[0], 1500).then((v) => { done(); o.got(m[1])(v); }, (e) => { done(); if (!m[1].text) m[1].state = 'no value: ' + String(e && e.message || e).slice(0, 60); }); } catch (e) { done(); } }
            });
        });
    }
    _got(r, v) {
        const t = words(v); if (t === r.text) return;
        if (r.text) { r.was = r.text; r.n++; r.at = Date.now(); }
        r.text = t || 'empty'; r.state = '';
        this.log.info('belts live: ' + r.name + ': ' + JSON.stringify(v).slice(0, 900));
        this._changed();
    }
    /* for the page: what changed last first, then what has a value, then the rest */
    lines() {
        const l = this.rows.slice().sort((a, b) => b.at - a.at || (b.text ? 1 : 0) - (a.text ? 1 : 0));
        return ['LIVE: ' + this.say].concat(l.map((r) => (r.n ? '* ' : '') + r.name + ':  ' + (r.text ? r.text + (r.n ? '   (changed ' + r.n + ' x, before: ' + r.was + ')' : '') : r.state)));
    }
    _shut(x) { try { const p = x.shutdown && x.shutdown(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* gone */ } }
    stop() { this.run++; this.on = false; clearInterval(this.timer); this.timer = null; this.open.forEach((o) => this._shut(o.x)); this.open = []; }
}
module.exports = { BeltsLive, BOOST, BRAKE, choose, words };
