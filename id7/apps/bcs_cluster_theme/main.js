// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS Cluster (iDrive 7): BCS's own themes on the instrument cluster. This app reads the car (data.js, listens only),
 * draws the cluster (scene.js, through bcs-nav-render) and has three pages on the centre screen:
 *   Themes     the four themes with their pictures; on / off; the start animation again
 *   Use        while driving or parked only; in which driving modes; which pages the BC button steps through
 *   Settings   km/h or mph, Celsius or Fahrenheit, PS / hp / kW, the redline, the G-force peak
 * First start: the disclaimer. Locked with the BCS Store (store_lock.js): nothing drawn on the cluster, the lock page.
 * No service of its own and nothing sent to the car.
 */
const mgu = require('./kit/mgu');
const { setImage } = require('./kit/record');
const zlib = require('zlib');
const BCS_LOGO = require('./bcs_logo');
const M = require('./model');
const T = require('./themes');
const { CarData } = require('./data');
const { ClusterScene, PAGE_NAME } = require('./scene');
const { NavFeed, MediaFeed } = require('./feeds');
const { StoreLock } = require('./store_lock');

const W = 1600, H = 520;
const APP_VERSION = String(mgu.SPEC.version).split('-')[0];
const LOGO_PID = 2, SHOT_PID = 10;
const LIT = { literal: true }, LITB = { literal: true, font: 'bold' };
const C = { bg: '#0f0f0f', box: '#1b1b1b', pill: '#262626', text: '#f1f1f1', dim: '#9a9a9a', faint: '#6a6a6a', red: '#d54527', blue: '#136bad', amber: '#ffb020', green: '#39d353' };
const TICK_MS = 200, RPM_EVERY = 45, G_EVERY = 60;

process.on('uncaughtException', (e) => { try { mgu.log.error('uncaught', e); } catch (x) { /* nothing left */ } });

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx, env = process.env;
        let s = M.clean((k) => settings.get(k));
        const agreed = () => settings.get('agreed') === M.AGREED;
        const lock = new StoreLock({ dir: ctx.dataDir, log: log, socket: env.BCS_UPDATER_SOCK });
        let mode = lock.locked() ? 'lock' : agreed() ? 'main' : 'risk', tab = 'themes';
        let dirty = true, focusKey = null, viewLoop = null, last = null;
        const kick = () => { dirty = true; if (viewLoop && viewLoop.kick) viewLoop.kick(); };

        /* ---------- the cluster ---------- */
        let scene = null, rebuild = false, dec = { show: false, now: true, why: '' }, stillAt = Date.now();
        const media = new MediaFeed(ctx, log, ctx.dataDir), nav = new NavFeed();
        let navOut = nav.out, navAt = 0, rpmAt = 0, rpmTimer = null, gAt = 0;
        const units = () => ({ speed: s.speed, temp: s.temp, power: s.power });
        const guard = (fn) => (a) => { try { fn(a); } catch (e) { log.error('cluster', e); } };
        const car = new CarData({
            onSpeed: guard(() => { if (scene) scene.speed(car.now(units()).speed); }),
            onRpm: guard(() => {
                if (!scene || rpmTimer) return;
                const go = () => { rpmTimer = null; rpmAt = Date.now(); if (scene) scene.rpm(car.rpm); };
                const wait = RPM_EVERY - (Date.now() - rpmAt);
                if (wait <= 0) go(); else rpmTimer = setTimeout(guard(go), wait);
            }),
            // the dot goes where the body is pushed: braking forward (up), a left bend to the right
            onG: guard(() => { const t = Date.now(); if (!scene || t - gAt < G_EVERY) return; gAt = t; scene.g(s.g_flip ? -car.gLat : car.gLat, car.gLong); }),
            onBc: guard((why) => { if (scene && scene.next()) log.info('left side: ' + why); }),
        });
        function makeScene() {
            const sc = new ClusterScene({ theme: s.theme, redline: s.redline, shift: M.shiftAt(s.redline), pages: M.pagesOf(s), page: settings.get('page'), socket: env.BCS_CLUSTER_CR, log: log });
            sc.on('state', (st) => { log.info('cluster: ' + st); kick(); });
            sc.on('page', (p) => { settings.set('page', p); kick(); });
            return sc;
        }
        function dropScene() { if (scene) scene.close(); scene = null; rebuild = false; }
        const tick = guard(() => {
            const t = Date.now(), d = car.now(units(), t);
            if (d.moving) stillAt = t;
            const was = dec.why + dec.show;
            dec = M.decide({ s: s, agreed: agreed(), locked: lock.locked(), fresh: d.fresh, moving: d.moving, stillMs: t - stillAt, gear: d.gear, mode: d.mode });
            if (was !== dec.why + dec.show) { log.info('cluster wanted: ' + (dec.show ? 'yes' : 'no, ' + dec.why)); kick(); }
            // loaded ahead only where it can be wanted; off, locked or not agreed: nothing of ours in the cluster's memory
            const keep = s.on && agreed() && !lock.locked() && M.pagesOf(s).length > 0;
            if (!keep || rebuild) {
                if (scene) {
                    scene.show(false, dec.now && !rebuild);
                    if (['shown', 'intro', 'arming', 'closing'].indexOf(scene.state) >= 0) return;
                    dropScene();
                }
                media.active(false);
                if (!keep) return;
            }
            if (!scene) scene = makeScene();
            const page = scene.page, up = scene.state === 'shown' || scene.state === 'intro' || scene.state === 'arming';
            media.active(up && page === 'media');
            if (up && page === 'nav' && t - navAt >= 1000) { navAt = t; nav.poll((o) => { navOut = o; }); }
            scene.update(d, page === 'media' ? media.now() : null, navOut);
            scene.show(dec.show, dec.now);
        });

        lock.on('change', () => {
            if (lock.locked()) { mode = 'lock'; dropScene(); } else if (mode === 'lock') mode = agreed() ? 'main' : 'risk';
            tick(); kick();
        });
        lock.start();
        car.start(ctx, log);
        setInterval(tick, TICK_MS);

        const BUILT_IN = ['theme', 'redline', 'page_nav', 'page_media', 'page_g'];   // a change of these: the scene made again
        function set(key, value) {
            if (s[key] === value) return;
            settings.set(key, value);
            s = M.clean((k) => settings.get(k));
            log.info('set ' + key + ' ' + value);
            if (BUILT_IN.indexOf(key) >= 0 && scene) rebuild = true;
            tick(); kick();
        }

        if (ctx.onPageFocus) ctx.onPageFocus((key) => { if (key !== focusKey) { focusKey = key; dirty = true; } });

        /* ---------- drawing the centre screen ---------- */
        const fit = (cv, str, size, w, opts) => {
            str = String(str || '');
            if (cv.textWidth(str, size, opts) <= w) return str;
            let lo = 0, hi = str.length;
            while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cv.textWidth(str.slice(0, m) + '…', size, opts) <= w) lo = m; else hi = m - 1; }
            return str.slice(0, lo).replace(/\s+$/, '') + '…';
        };
        function paragraph(cv, text, size, maxW) {
            const ls = [];
            String(text).split(/\s+/).forEach((wd) => {
                const t = ls.length ? ls[ls.length - 1] + ' ' + wd : wd;
                if (ls.length && cv.textWidth(t, size, LIT) <= maxW) ls[ls.length - 1] = t; else ls.push(wd);
            });
            return ls;
        }
        let logoSent = false;
        function logo(cv, x, y) {
            if (cv.place && cv.picture) {
                if (!logoSent) { setImage(LOGO_PID, BCS_LOGO.w, BCS_LOGO.h, Buffer.from(BCS_LOGO.rgba, 'base64')); logoSent = true; }
                cv.picture(LOGO_PID, x, y, BCS_LOGO.w, BCS_LOGO.h, 0);
            } else {
                const k = BCS_LOGO.h / 127;
                ['#136bad', '#044375', '#d54527'].forEach((c, i) => {
                    const X = (v) => x + Math.round((v + 56 * i) * k);
                    cv.quad([[X(84), y], [X(136), y], [X(52), y + BCS_LOGO.h], [X(0), y + BCS_LOGO.h]], c);
                });
                cv.text('BCS', x + Math.round(250 * k), y + BCS_LOGO.h - 6, 30, '#ffffff', LITB);
            }
        }
        // the themes' pictures, drawn by the same shaders (tools/cluster_preview): unpacked the first time they show
        let shots = false;
        function shot(cv, id, x, y, w, h) {
            const P = require('./previews');
            if (!(cv.place && cv.picture)) { cv.roundRect(x, y, w, h, 8, '#05070b'); return; }
            if (!shots) {
                shots = true;
                T.ORDER.forEach((k, i) => {
                    const rgb = zlib.inflateSync(Buffer.from(P[k], 'base64')), px = Buffer.alloc(P.w * P.h * 4, 255);
                    for (let a = 0, b = 0; a < rgb.length; a += 3, b += 4) { px[b] = rgb[a]; px[b + 1] = rgb[a + 1]; px[b + 2] = rgb[a + 2]; }
                    setImage(SHOT_PID + i, P.w, P.h, px);
                });
            }
            cv.picture(SHOT_PID + T.ORDER.indexOf(id), x, y, w, h, 10);
        }
        const focused = (k) => focusKey === k;
        function button(cv, x, y, w, h, label, key, fn, accent, off) {
            const f = focused(key) && !off;
            cv.roundRect(x, y, w, h, h / 2, f ? '#ffffff' : off ? C.box : accent ? C.red : C.pill);
            cv.text(fit(cv, label, 26, w - 24, LITB), x + w / 2, y + h / 2 + 9, 26, f ? '#0f0f0f' : off ? C.faint : '#ffffff', { literal: true, font: 'bold', align: 'center' });
            if (!off) cv.target(x, y, w, h, () => { fn(); kick(); }, key, h / 2);
        }
        function segment(cv, key, opts, x, y, w, cur, pick) {
            const h = 56, pad = 5, cw = (w - pad * 2) / opts.length;
            cv.roundRect(x, y, w, h, h / 2, C.box);
            opts.forEach(([v, label], i) => {
                const k = 'set:' + key + ':' + v, bx = Math.round(x + pad + i * cw), bw = Math.round(cw), on = v === cur, f = focused(k);
                if (on || f) cv.roundRect(bx, y + pad, bw, h - pad * 2, (h - pad * 2) / 2, f ? '#ffffff' : C.red);
                cv.text(label, bx + bw / 2, y + h / 2 + 9, 25, f ? '#0f0f0f' : on ? '#ffffff' : '#cfcfcf', { literal: true, font: on ? 'bold' : undefined, align: 'center' });
                cv.target(bx, y + pad, bw, h - pad * 2, () => { pick(v); kick(); }, k, (h - pad * 2) / 2);
            });
        }
        // a label at the left of w, its switch at the right
        function toggle(cv, key, x, y, w, label, on, fn) {
            const k = 'set:' + key, tw = 84, h = 44, f = focused(k), sx = x + w - tw;
            cv.text(fit(cv, label, 26, w - tw - 20, LIT), x, y + 31, 26, C.text, LIT);
            if (f) cv.roundRect(sx - 6, y - 6, tw + 12, h + 12, (h + 12) / 2, '#ffffff');
            cv.roundRect(sx, y, tw, h, h / 2, on ? C.red : '#3a3a3a');
            cv.circle(on ? sx + tw - h / 2 : sx + h / 2, y + h / 2, h / 2 - 6, '#ffffff');
            cv.target(x - 8, y - 6, w + 16, h + 12, () => { fn(); kick(); }, k, h / 2);
        }
        function header(cv, x0, top) {
            logo(cv, x0, top + 4);
            cv.text('CLUSTER', x0 + BCS_LOGO.w + 14, top + 34, 34, '#ffffff', LITB);
            segment(cv, 'tab', [['themes', 'Themes'], ['use', 'Use'], ['settings', 'Settings']], x0 + 390, top - 8, 500, tab, (v) => { tab = v; });
            const hl = M.headline(dec, scene ? scene.status() : null);
            const tw = cv.textWidth(hl[0], 24, LITB), cw = tw + 64, cx = W - 40 - cw;
            cv.roundRect(cx, top - 2, cw, 44, 22, C.box);
            cv.circle(cx + 26, top + 20, 8, hl[1]);
            cv.text(hl[0], cx + 44, top + 28, 24, '#ffffff', LITB);
        }
        function footer(cv, x0, bottom, note, warn) {
            const vt = 'Developed by BCS · v' + APP_VERSION, vw = cv.textWidth(vt, 20, LIT);
            cv.text(vt, W - 40 - vw, bottom - 19, 20, C.faint, LIT);
            if (note) cv.text(fit(cv, note, 21, W - 80 - vw - x0, LIT), x0, bottom - 19, 21, warn ? C.amber : C.dim, LIT);
        }

        function drawThemes(cv, x0, top, bottom) {
            const gap = 20, n = T.ORDER.length, w = Math.floor((W - 40 - x0 - gap * (n - 1)) / n), ih = Math.round(w * 720 / 1920), y = top + 74, h = ih + 96;
            T.ORDER.forEach((id, i) => {
                const th = T.THEMES[id], x = x0 + i * (w + gap), on = s.theme === id, k = 'theme:' + id, f = focused(k);
                cv.roundRect(x - 4, y - 4, w + 8, h + 8, 16, f ? '#ffffff' : on ? C.red : C.bg);
                cv.roundRect(x, y, w, h, 13, C.box);
                shot(cv, id, x + 8, y + 8, w - 16, ih);
                cv.text(th.name, x + 18, y + ih + 42, 28, '#ffffff', LITB);
                if (on) { const t = 'SELECTED', tw = cv.textWidth(t, 18, LITB); cv.roundRect(x + w - tw - 38, y + ih + 18, tw + 24, 30, 15, C.red); cv.text(t, x + w - tw - 26, y + ih + 39, 18, '#ffffff', LITB); }
                paragraph(cv, th.text, 19, w - 32).slice(0, 2).forEach((l, j) => cv.text(l, x + 18, y + ih + 66 + j * 22, 19, C.dim, LIT));
                cv.target(x, y, w, h, () => { set('theme', id); kick(); }, k, 13);
            });
            const by = y + h + 24;
            toggle(cv, 'on', x0, by, 330, 'BCS Cluster', s.on, () => set('on', !s.on));
            const can = !!scene && scene.state === 'shown';
            button(cv, x0 + 380, by - 4, 340, 52, 'Play start animation', 'act:replay', () => { if (scene) scene.replay(); }, false, !can);
            footer(cv, x0, bottom, s.on && !dec.show ? 'Now: ' + dec.why : 'Choose a theme: it changes on the cluster at once.', s.on && !dec.show);
        }

        function drawUse(cv, x0, top, bottom) {
            const colW = 620, rx = x0 + colW + 70, rw = W - 40 - rx;
            const label = (x, y, t) => cv.text(t, x, y, 22, C.dim, LIT);
            let y = top + 92;
            label(x0, y, 'When');
            y += 18;
            toggle(cv, 'on', x0, y, colW, 'BCS Cluster', s.on, () => set('on', !s.on));
            y += 58;
            toggle(cv, 'driving', x0, y, colW, 'Use while driving', s.driving, () => set('driving', !s.driving));
            y += 88;
            label(x0, y, 'In these driving modes');
            y += 18;
            [['comfort', 'COMFORT'], ['sport', 'SPORT'], ['eco', 'ECO PRO']].forEach((q) => { toggle(cv, q[0], x0, y, colW, q[1], s[q[0]], () => set(q[0], !s[q[0]])); y += 56; });
            let ry = top + 92;
            label(rx, ry, 'Left side of the cluster: the BC button steps through');
            ry += 18;
            [['page_nav', 'BCS NAV map'], ['page_media', 'Music: album, title, time'], ['page_g', 'G-force']].forEach((q) => {
                // (the last one left stays on)
                toggle(cv, q[0], rx, ry, rw, q[1], s[q[0]], () => { if (!s[q[0]] || M.pagesOf(s).length > 1) set(q[0], !s[q[0]]); });
                ry += 58;
            });
            ry += 14;
            const st = scene ? scene.status() : null, up = !!st && st.state === 'shown';
            cv.text('Now: ' + (up ? PAGE_NAME[st.page] : 'not shown'), rx, ry + 33, 26, up ? C.text : C.faint, LIT);
            button(cv, W - 40 - 200, ry, 200, 52, 'Next page', 'act:next', () => { if (scene) scene.next(); }, false, !up || M.pagesOf(s).length < 2);
            footer(cv, x0, bottom, s.driving ? 'While driving, BMW\'s speed limits and assistance displays behind the theme are covered. Try it parked first.'
                : 'Parked only: BMW\'s own cluster comes back by itself as soon as the car moves.', s.driving);
        }

        function keyBtn(cv, x, y, sz, sym, k, fn, on) {
            const f = focused(k), col = f ? '#0f0f0f' : on ? '#ffffff' : C.faint, cx = x + sz / 2, cy = y + sz / 2, a = sz * 0.2, t = 5;
            cv.roundRect(x, y, sz, sz, sz / 2, f ? '#ffffff' : on ? C.pill : C.box);
            cv.fillRect(Math.round(cx - a), Math.round(cy - t / 2), Math.round(2 * a), t, col);
            if (sym === 'plus') cv.fillRect(Math.round(cx - t / 2), Math.round(cy - a), t, Math.round(2 * a), col);
            if (on) cv.target(x, y, sz, sz, () => { fn(); kick(); }, k, sz / 2);
        }
        function drawSettings(cv, x0, top, bottom) {
            const colW = 600, rx = x0 + colW + 80, rw = W - 40 - rx;
            const label = (x, y, t) => cv.text(t, x, y, 22, C.dim, LIT);
            let y = top + 92;
            [['speed', 'Speed'], ['temp', 'Temperature'], ['power', 'Power']].forEach((q) => {
                label(x0, y, q[1]);
                segment(cv, q[0], M.CHOICES[q[0]], x0, y + 12, colW, s[q[0]], (v) => set(q[0], v));
                y += 100;
            });
            let ry = top + 92;
            label(rx, ry, 'Redline (the rev counter turns red here)');
            keyBtn(cv, rx, ry + 12, 64, 'minus', 'red:less', () => set('redline', M.redlineStep(s.redline, -1)), s.redline > M.REDLINE.min);
            cv.roundRect(rx + 80, ry + 12, 260, 64, 32, C.box);
            cv.text(s.redline + ' rpm', rx + 210, ry + 55, 30, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            keyBtn(cv, rx + 356, ry + 12, 64, 'plus', 'red:more', () => set('redline', M.redlineStep(s.redline, 1)), s.redline < M.REDLINE.max);
            ry += 116;
            label(rx, ry, 'G-force');
            toggle(cv, 'g_flip', rx, ry + 18, rw, 'Swap left and right', s.g_flip, () => set('g_flip', !s.g_flip));
            ry += 84;
            cv.text('Peak ' + car.peak.toFixed(2) + ' g', rx, ry + 33, 26, C.text, LIT);
            button(cv, W - 40 - 200, ry, 200, 52, 'Reset peak', 'act:peak', () => { car.peak = 0; }, false, !car.peak);
            footer(cv, x0, bottom, 'Car: the units your BMW is set to.');
        }

        function drawRisk(cv, x0, top, bottom) {
            const mid = (x0 + W) / 2;
            logo(cv, Math.round(mid - BCS_LOGO.w / 2), top);
            cv.text('Before you start', mid, top + 86, 34, C.amber, { literal: true, font: 'bold', align: 'center' });
            paragraph(cv, M.DISCLAIMER, 26, W - x0 - 160).slice(0, 7).forEach((l, i) => cv.text(l, mid, top + 136 + i * 36, 26, '#ffffff', { literal: true, align: 'center' }));
            const by = Math.min(bottom - 90, top + 136 + 7 * 36 + 10);
            if (!cv.own) { cv.text('Agreeing needs the touchscreen', mid, by + 40, 24, C.dim, { literal: true, align: 'center' }); return; }
            button(cv, mid - 330, by, 300, 72, 'I agree', 'risk:ok', () => { settings.set('agreed', M.AGREED); log.info('disclaimer: agreed'); mode = lock.locked() ? 'lock' : 'main'; tick(); }, true);
            button(cv, mid + 30, by, 300, 72, 'Exit', 'risk:exit', () => { Promise.resolve(ui.close('VIEW')).catch((e) => log.warn('exit: ' + e)); });
        }

        function drawLock(cv, x0, top) {
            const mid = (x0 + W) / 2, lx = Math.round(mid - BCS_LOGO.w / 2), ly = top + 20;
            logo(cv, lx, ly);
            // (10 taps on the logo: the Store's own one-time technician unlock, bcs_lock.js)
            cv.target(lx - 20, ly - 20, BCS_LOGO.w + 40, BCS_LOGO.h + 40, () => { if (lock.tap()) { mode = agreed() ? 'main' : 'risk'; tick(); } kick(); }, 'lock:logo', 12);
            const cx = mid, cy = top + 190;
            cv.arc(cx, cy - 30, 34, 46, -90, 90, C.amber);
            cv.roundRect(cx - 62, cy - 30, 124, 96, 16, C.amber);
            cv.circle(cx, cy + 12, 12, C.bg);
            cv.text('Locked by BCS', mid, cy + 128, 38, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            cv.text('Contact BCS Automotive Solutions', mid, cy + 174, 26, C.dim, { literal: true, align: 'center' });
        }

        function render() {
            if (!dirty && last) return ui.image('VIEW_GFX', last);
            dirty = false;
            const cv = ctx.canvas(W, H).clear(C.bg);
            const pl = cv.place, tx = pl && pl.touchX !== undefined ? pl.touchX : 84;
            const x0 = Math.max(60, pl && pl.scale ? Math.ceil((tx - (pl.ox || 0)) / pl.scale) + 40 : 130);   // right of the HMI's back column
            const top = cv.own ? 24 : 48, bottom = H + (cv.own ? cv.extra || 0 : 0);
            if (mode === 'lock') drawLock(cv, x0, top);
            else if (mode === 'risk') drawRisk(cv, x0, top, bottom);
            else { header(cv, x0, top); (tab === 'use' ? drawUse : tab === 'settings' ? drawSettings : drawThemes)(cv, x0, top, bottom); }
            last = cv;
            return ui.image('VIEW_GFX', cv);
        }
        setInterval(() => { dirty = true; }, 1000);
        viewLoop = ctx.loop('VIEW', 4, render);
        log.info('BCS CLUSTER ' + APP_VERSION + ' started: ' + JSON.stringify(s) + (agreed() ? '' : ' (disclaimer not agreed yet)'));
    },
});
