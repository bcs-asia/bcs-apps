// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS CLUSTER (iDrive 7): the phone's navigation map and BCS TUBE's picture on the instrument cluster and the HUD.
 *
 * One page, minimal: what shows (Phone map / BCS TUBE / Off), where (Cluster / HUD / Both), the map's size on the
 * cluster (Normal: the cluster's own map slot; Full: the middle of the cluster between the dials), the turn card with
 * the arrival time (on the cluster map: Top / Below / Off; on the HUD: on / off), and what each part is doing.
 *
 * Three programs do the work, this app only tells them:
 *   - BCS Cluster Map (bcs-cluster-map, our fork of Robert Nisipeanu's waze-on-cluster, through waze_cluster_control.js): the phone's map on the
 *     cluster's map slot and the HUD, its turn card in normal size, its patches of CarPlay / Android Auto;
 *   - bcs-cluster-d (clusterd_client.js): full size, the HUD turn card, BCS TUBE's picture (parked only: this app
 *     sends the car's speed every second; no app, no picture);
 *   - the BCS Store's remote lock (store_lock.js): locked there, locked here (everything off, the lock page).
 * First start: the BCS disclaimer; nothing of BCS CLUSTER's own is drawn on the cluster before I agree.
 */
const mgu = require('./kit/mgu');
const { setImage } = require('./kit/record');
const Parked = require('./kit/parked');
const BCS_LOGO = require('./bcs_logo');
const M = require('./model');
const { WazeClusterControl } = require('./waze_cluster_control');
const { StoreLock } = require('./store_lock');
const { Clusterd } = require('./clusterd_client');

const W = 1600, H = 520;
const APP_VERSION = String(mgu.SPEC.version).split('-')[0];
const LOGO_PID = 2;
const LIT = { literal: true }, LITB = { literal: true, font: 'bold' };
const C = { bg: '#0f0f0f', box: '#1b1b1b', pill: '#262626', text: '#f1f1f1', dim: '#9a9a9a', faint: '#6a6a6a', red: '#d54527', blue: '#136bad', amber: '#ffb020', green: '#39d353' };

process.on('uncaughtException', (e) => { try { mgu.log.error('uncaught', e); } catch (x) { /* nothing left */ } });

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        let s = M.clean((k) => settings.get(k));
        const agreed = () => settings.get('agreed') === M.AGREED;
        let mode = agreed() ? 'main' : 'risk', dirty = true, focusKey = null, viewLoop = null;
        const kick = () => { dirty = true; if (viewLoop && viewLoop.kick) viewLoop.kick(); };

        /* ---------- the parts ---------- */
        const parked = Parked.watch(ctx, log, { strict: true });
        const env = process.env;   // (the tests' sockets)
        const woc = new WazeClusterControl({ log: log, renderPath: env.BCS_WOC_RENDER, patchPath: env.BCS_WOC_PATCH, pendingPath: env.BCS_WOC_PENDING, aaPendingPath: env.BCS_WOC_AA_PENDING });
        const svc = new Clusterd({ socket: env.BCS_CLUSTER_SOCK });
        const lock = new StoreLock({ dir: ctx.dataDir, log: log, socket: env.BCS_UPDATER_SOCK });
        const blocked = () => lock.locked() || !agreed();
        svc.onConnect = () => [{ cmd: 'hello', app: APP_VERSION }, { cmd: 'lock', on: blocked() }, Object.assign({ cmd: 'set' }, s)];
        woc.on('change', kick);
        svc.on('status', kick).on('up', kick).on('down', kick);
        lock.on('change', () => { svc.send({ cmd: 'lock', on: blocked() }); if (lock.locked()) mode = 'lock'; else if (mode === 'lock') mode = agreed() ? 'main' : 'risk'; sync(true); kick(); });
        if (lock.locked()) mode = 'lock';
        woc.open();
        svc.connect();
        lock.start();

        /* the settings: kept in the app, told to bcs-cluster-d, and to BCS Cluster Map where it is its part */
        function set(key, value) {
            if (s[key] === value) return;
            settings.set(key, value);
            s = M.clean((k) => settings.get(k));
            log.info('set ' + key + ' ' + value);
            const o = { cmd: 'set' };
            o[key] = value;
            svc.send(o);
            sync(true);
            kick();
        }
        // BCS Cluster Map as these settings want it: where the map shows, the turn card's place. Each asked at most
        // every 1.5 s, and only once its own status has said (canChooseShownOn: both of its sockets up)
        let wocAskedAt = 0, cardAskedAt = 0;
        function sync(now) {
            const t = Date.now();
            const want = M.wocShow(s, blocked());
            if (agreed() || lock.locked()) {
                if (woc.canChooseShownOn() && woc.shownOn() !== want && (now || t - wocAskedAt > 1500)) { wocAskedAt = t; woc.showOn(want); }
                const card = woc.turnCard();
                if (card !== null && card !== s.card && woc.clusterOn() !== false && (now || t - cardAskedAt > 1500)) {
                    cardAskedAt = t;
                    woc.render.send({ cmd: 'turn_card', mode: s.card });
                }
            }
        }
        // the car's speed for bcs-cluster-d, every second (video only while it says parked, fresh)
        setInterval(() => {
            try { svc.send({ cmd: 'drive', parked: !parked.moving() }); sync(false); } catch (e) { log.error('tick', e); }
        }, 1000);

        /* ---------- the bar (where the page's buttons can't be tapped: no kit screen) ---------- */
        ui.onClick('BTN_SOURCE', () => set('source', M.next('source', s.source)));
        ui.onClick('BTN_SHOW', () => set('show', M.next('show', s.show)));
        ui.onClick('BTN_SIZE', () => set('size', M.next('size', s.size)));
        ui.onClick('BTN_CARD', () => set('card', M.next('card', s.card)));
        ui.onClick('BTN_HUD', () => set('hud_card', !s.hud_card));
        if (ctx.onPageFocus) ctx.onPageFocus((key) => { if (key !== focusKey) { focusKey = key; dirty = true; } });

        /* ---------- drawing ---------- */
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
                // where pictures can't be drawn: the mark's three stripes and the name
                const k = BCS_LOGO.h / 127;
                ['#136bad', '#044375', '#d54527'].forEach((c, i) => {
                    const X = (v) => x + Math.round((v + 56 * i) * k);
                    cv.quad([[X(84), y], [X(136), y], [X(52), y + BCS_LOGO.h], [X(0), y + BCS_LOGO.h]], c);
                });
                cv.text('BCS', x + Math.round(250 * k), y + BCS_LOGO.h - 6, 30, '#ffffff', LITB);
            }
        }
        const focused = (k) => focusKey === k;
        function button(cv, x, y, w, h, label, key, fn, accent) {
            const f = focused(key);
            cv.roundRect(x, y, w, h, h / 2, f ? '#ffffff' : accent ? C.red : C.pill);
            cv.text(fit(cv, label, 26, w - 24, LITB), x + w / 2, y + h / 2 + 9, 26, f ? '#0f0f0f' : '#ffffff', { literal: true, font: 'bold', align: 'center' });
            cv.target(x, y, w, h, () => { fn(); kick(); }, key, h / 2);
        }
        // a segmented control: the choices in one rounded box, the one chosen filled
        function segment(cv, key, x, y, w, cur, enabled) {
            const opts = M.CHOICES[key], h = 56, pad = 5, cw = (w - pad * 2) / opts.length;
            cv.roundRect(x, y, w, h, h / 2, C.box);
            opts.forEach(([v, label], i) => {
                const k = 'set:' + key + ':' + v, bx = Math.round(x + pad + i * cw), bw = Math.round(cw), on = v === cur, f = focused(k);
                if (on || f) cv.roundRect(bx, y + pad, bw, h - pad * 2, (h - pad * 2) / 2, f ? '#ffffff' : enabled ? C.red : '#3a3a3a');
                cv.text(label, bx + bw / 2, y + h / 2 + 9, 25, f ? '#0f0f0f' : on ? '#ffffff' : enabled ? '#cfcfcf' : C.faint, { literal: true, font: on ? 'bold' : undefined, align: 'center' });
                if (enabled) cv.target(bx, y + pad, bw, h - pad * 2, () => { set(key, v); kick(); }, k, (h - pad * 2) / 2);
            });
        }
        function toggle(cv, key, x, y, label, on, enabled, fn) {
            const k = 'set:' + key, w = 84, h = 44, f = focused(k), lw = cv.textWidth(label, 25, LIT);
            cv.text(label, x, y + 31, 25, enabled ? C.text : C.faint, LIT);
            const sx = x + lw + 24;
            if (f) cv.roundRect(sx - 6, y - 6, w + 12, h + 12, (h + 12) / 2, '#ffffff');
            cv.roundRect(sx, y, w, h, h / 2, on && enabled ? C.red : '#3a3a3a');
            cv.circle(on ? sx + w - h / 2 : sx + h / 2, y + h / 2, h / 2 - 6, enabled ? '#ffffff' : '#9a9a9a');
            if (enabled) cv.target(x - 8, y - 10, lw + 24 + w + 20, h + 20, () => { fn(); kick(); }, k, h / 2);
        }
        function header(cv, x0, top) {
            logo(cv, x0, top);
            cv.text('CLUSTER', x0 + BCS_LOGO.w + 14, top + 30, 34, '#ffffff', LITB);
            const hl = M.headline({ locked: lock.locked(), agreed: agreed(), service: svc.status, s: s, map: woc.mapText().replace(/^Cluster map: /, '') });
            const tw = cv.textWidth(hl[0], 24, LITB), cw = tw + 64, cx = W - 40 - cw;
            cv.roundRect(cx, top - 4, cw, 44, 22, C.box);
            cv.circle(cx + 26, top + 18, 8, hl[1]);
            cv.text(hl[0], cx + 44, top + 26, 24, '#ffffff', LITB);
        }
        function footer(cv, x0, bottom) {
            const vt = 'v' + APP_VERSION + (svc.status ? ' · bcs-cluster-d ' + svc.status.version : '');
            const vw = cv.textWidth(vt, 20, LIT), fx = W - 40 - vw, fy = bottom - 26;
            cv.text(vt, fx, fy + 7, 20, C.faint, LIT);
            const lx = fx - 18 - BCS_LOGO.w;
            logo(cv, lx, Math.round(fy - BCS_LOGO.h / 2));
            const dt = 'Developed by';
            cv.text(dt, lx - 14 - cv.textWidth(dt, 20, LIT), fy + 7, 20, C.dim, LIT);
            return lx - 40 - cv.textWidth(dt, 20, LIT);   // the room left of it
        }

        function drawMain(cv, x0, top, bottom) {
            header(cv, x0, top);
            const on = s.source !== 'off', video = s.source === 'video';
            const colW = 620, gap = 60, rx = x0 + colW + gap, rw = W - 40 - rx;
            let y = top + 76;
            const label = (x, yy, t) => cv.text(t, x, yy, 22, C.dim, LIT);
            // left: what, where, how big
            label(x0, y, 'Show'); segment(cv, 'source', x0, y + 12, colW, s.source, true);
            y += 98;
            label(x0, y, 'On'); segment(cv, 'show', x0, y + 12, colW, s.show, on);
            y += 98;
            label(x0, y, 'Map size on the cluster'); segment(cv, 'size', x0, y + 12, Math.round(colW * 2 / 3), s.size, on && s.show !== 'hud');
            // right: the turn card, the status
            let ry = top + 76;
            label(rx, ry, 'Turn card & arrival time on the cluster'); segment(cv, 'card', rx, ry + 12, rw, s.card, on && !video);
            ry += 98;
            toggle(cv, 'hud_card', rx, ry, 'Turn card & arrival time on the HUD', s.hud_card, on && !video, () => set('hud_card', !s.hud_card));
            // an example card for 10 s, to see where it lands (BCS Cluster Map's on the map; ours on the HUD / full size)
            if (on && !video) button(cv, W - 40 - 200, ry - 4, 200, 52, 'Example', 'act:example', () => { svc.send({ cmd: 'example' }); woc.showTurnCardExample(); });
            ry += 76;
            const lines = [];
            lines.push(['CarPlay map: ' + woc.statusText().replace(/^Status: /, ''), C.text]);
            const aa = woc.aaStatusText ? woc.aaStatusText().replace(/^Status: /, '') : '';
            if (aa) lines.push(['Android Auto map: ' + aa, C.text]);
            lines.push([woc.mapText(), C.dim]);
            if (!svc.status) lines.push(['BCS cluster service (bcs-cluster-d) not running: install it from the BCS Store', C.amber]);
            else {
                if (on && !video) lines.push([M.guideLine(svc.status), C.dim]);
                if (svc.status.full !== 'off' && svc.status.full !== 'live' && svc.status.full !== 'video' && s.size === 'full')
                    lines.push(['Full size: ' + (svc.status.full_reason || svc.status.full), C.amber]);
            }
            lines.slice(0, 5).forEach(([t, c], i) => cv.text(fit(cv, t, 22, rw, LIT), rx, ry + 8 + i * 32, 22, c, LIT));
            // one action where the map needs one
            let ay = ry + 8 + Math.min(5, lines.length) * 32 + 4;
            const act = woc.canRestart() ? ['Restart head unit', 'act:restart', () => woc.requestRestart()]
                : woc.canEnable() ? ['Turn on the CarPlay map', 'act:cp', () => woc.enableMap()]
                    : woc.canEnableAa && woc.canEnableAa() ? ['Turn on the Android Auto map', 'act:aa', () => woc.enableAa()] : null;
            if (act && ay + 56 < bottom - 50) button(cv, rx, ay, Math.min(rw, 420), 56, act[0], act[1], act[2], true);
            // the bottom line: what to know about the choice made
            const room = footer(cv, x0, bottom) - x0;
            const note = video ? M.videoLine(svc.status)
                : on && s.size === 'full' && s.show !== 'hud' ? 'Full size: the map fills the middle of the cluster; the speed stays. The cluster hides its own media list meanwhile.'
                    : on ? 'Set Instrument cluster › Central display area to Map view for the map.' : 'BCS CLUSTER is off: the cluster and the HUD show BMW\'s own content.';
            if (note) cv.text(fit(cv, note, 21, room, LIT), x0, bottom - 19, 21, C.dim, LIT);
        }

        function drawRisk(cv, x0, top, bottom) {
            const mid = (x0 + W) / 2;
            logo(cv, Math.round(mid - BCS_LOGO.w / 2), top);
            cv.text('Before you start', mid, top + 86, 34, C.amber, { literal: true, font: 'bold', align: 'center' });
            paragraph(cv, M.DISCLAIMER, 26, W - x0 - 160).slice(0, 7).forEach((l, i) => cv.text(l, mid, top + 136 + i * 36, 26, '#ffffff', { literal: true, align: 'center' }));
            const by = Math.min(bottom - 90, top + 136 + 7 * 36 + 10);
            if (!cv.own) { cv.text('Agreeing needs the touchscreen', mid, by + 40, 24, C.dim, { literal: true, align: 'center' }); return; }
            button(cv, mid - 330, by, 300, 72, 'I agree', 'risk:ok', () => {
                settings.set('agreed', M.AGREED);
                log.info('disclaimer: agreed');
                mode = lock.locked() ? 'lock' : 'main';
                svc.send({ cmd: 'lock', on: blocked() });
                sync(true);
            }, true);
            button(cv, mid + 30, by, 300, 72, 'Exit', 'risk:exit', () => { Promise.resolve(ui.close('VIEW')).catch((e) => log.warn('exit: ' + e)); });
        }

        function drawLock(cv, x0, top) {
            const mid = (x0 + W) / 2;
            // the BCS logo: 10 taps in a row unlock this install for good (the Store's own backdoor, bcs_lock.js)
            const lx = Math.round(mid - BCS_LOGO.w / 2), ly = top + 20;
            logo(cv, lx, ly);
            cv.target(lx - 20, ly - 20, BCS_LOGO.w + 40, BCS_LOGO.h + 40, () => { if (lock.tap()) { mode = agreed() ? 'main' : 'risk'; svc.send({ cmd: 'lock', on: blocked() }); sync(true); } kick(); }, 'lock:logo', 12);
            // a padlock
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
            // right of the HMI's back arrow column (its taps are the HMI's)
            const x0 = Math.max(60, pl && pl.scale ? Math.ceil((tx - (pl.ox || 0)) / pl.scale) + 40 : 130);
            const top = cv.own ? 24 : 48, bottom = H + (cv.own ? cv.extra || 0 : 0);
            if (mode === 'lock') drawLock(cv, x0, top, bottom);
            else if (mode === 'risk') drawRisk(cv, x0, top, bottom);
            else drawMain(cv, x0, top, bottom);
            last = cv;
            return ui.image('VIEW_GFX', cv);
        }
        let last = null;
        setInterval(() => { dirty = true; }, 1000);   // the status lines move on their own
        viewLoop = ctx.loop('VIEW', 4, render);
        log.info('BCS CLUSTER ' + APP_VERSION + ' started: ' + JSON.stringify(s) + (agreed() ? '' : ' (disclaimer not agreed yet)'));
    },
});
