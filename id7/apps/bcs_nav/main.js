// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/*
 * BCS NAV (iDrive 7): the phone's navigation map and BCS TUBE's picture on the instrument cluster and the HUD.
 *
 * One page, minimal: what shows (Phone map / BCS TUBE / Off), where (Cluster / HUD / Both), the map's size on the
 * cluster (Normal: the cluster's own map slot; Full: the middle of the cluster between the dials), the turn card with
 * the arrival time (on the cluster map: Top / Below / Off; on the HUD: on / off), and what each part is doing.
 *
 * Three programs do the work, this app only tells them:
 *   - BCS NAV Map (bcs-nav-map, our fork of Robert Nisipeanu's waze-on-cluster, through waze_cluster_control.js): the phone's map on the
 *     cluster's map slot and the HUD, its turn card in normal size, its patches of CarPlay / Android Auto;
 *   - bcs-nav-d (clusterd_client.js): full size, the HUD turn card, BCS TUBE's picture (parked only: this app
 *     sends the car's speed every second; no app, no picture);
 *   - the BCS Store's remote lock (store_lock.js): locked there, locked here (everything off, the lock page).
 * First start: the BCS disclaimer; nothing of BCS NAV's own is drawn on the cluster before I agree.
 * The HUD page: the HUD's size and place, for the phone's map (BCS NAV Map), BCS TUBE's picture and the turn card
 * (bcs-nav-d) alike. Send logs to BCS: BCS NAV Map's logs service saves its logs and posts them to BCS's log relay.
 */
const mgu = require('./kit/mgu');
const { setImage } = require('./kit/record');
const Parked = require('./kit/parked');
const { Right } = require('./right');   // 1.8.0: full size's right side, stepped by the BC button
const BCS_LOGO = require('./bcs_logo');
const M = require('./model');
const { WazeClusterControl, LineSocket } = require('./waze_cluster_control');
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
        // 1.1.0: 1.0.x's one source and where it showed, kept as each display's from now on
        if (settings.get('cluster') === undefined || settings.get('hud') === undefined) { settings.set('cluster', s.cluster); settings.set('hud', s.hud); }
        const agreed = () => settings.get('agreed') === M.AGREED;
        let mode = agreed() ? 'main' : 'risk', dirty = true, focusKey = null, viewLoop = null;
        const kick = () => { dirty = true; if (viewLoop && viewLoop.kick) viewLoop.kick(); };

        /* ---------- the parts ---------- */
        let newSpeed = () => {}, newReading = () => {};
        const parked = Parked.watch(ctx, log, { strict: true, onSpeed: (k) => newSpeed(k) });
        let svc = null;
        const right = new Right(ctx, log, settings, { active: () => !!(svc && svc.status && svc.status.full === 'live' && !svc.status.quiet), onArt: (a) => svc.send(Object.assign({ cmd: 'art' }, a)), onReading: () => newReading() });
        right.hpMax = s.hp_max;
        // the speed and the right side's page to bcs-nav-d (drawn over a live full-size map): on a change, at most
        // 25 times a second (power and engine speed), and every 2 s so it knows they are fresh; nothing while it is not live.
        // 1.8.2: a new speed at once (as it comes from the car, at most every 50 ms), not at the next 250 ms tick
        let vitalsSent = '', vitalsAt = 0, kmhSent = null, kmhAt = 0, kmhTimer = null;
        const sendVitals = () => {
            try {
                if (svc.status && svc.status.quiet) { right.now(); return; }   // 1.8.31: BCS CLUSTER draws the gauges
                const k = M.dashSpeed(parked.speed(), s.spd_unit), v = { kmh: k, unit: s.spd_unit, max: s.spd_max, gear: right.gearNow(), mode: right.mode, right: right.now() }, j = JSON.stringify(v), t = Date.now();
                if (j !== vitalsSent || t - vitalsAt >= 2000) { vitalsSent = j; vitalsAt = t; kmhSent = k; kmhAt = t; svc.send(Object.assign({ cmd: 'vitals' }, v)); }
            } catch (e) { log.error('vitals', e); }
        };
        newSpeed = (kmh) => {
            if (!svc || kmhTimer || M.dashSpeed(kmh, s.spd_unit) === kmhSent) return;
            kmhTimer = setTimeout(() => { kmhTimer = null; sendVitals(); }, Math.max(0, 50 - (Date.now() - kmhAt)));
        };
        // 1.8.9: power and engine speed as they come too, at most every 40 ms (bcs-nav-d moves the bars between
        // two of them)
        newReading = () => { if (svc && !kmhTimer) kmhTimer = setTimeout(() => { kmhTimer = null; sendVitals(); }, Math.max(0, 40 - (Date.now() - vitalsAt))); };
        setInterval(() => { if (svc) sendVitals(); }, 250);   // (1.8.14: bcs-nav-d moves the white line down by itself)
        const env = process.env;   // (the tests' sockets)
        const woc = new WazeClusterControl({ log: log, renderPath: env.BCS_WOC_RENDER, patchPath: env.BCS_WOC_PATCH, pendingPath: env.BCS_WOC_PENDING, aaPendingPath: env.BCS_WOC_AA_PENDING });
        svc = new Clusterd({ socket: env.BCS_CLUSTER_SOCK });
        const lock = new StoreLock({ dir: ctx.dataDir, version: APP_VERSION, log: log, socket: env.BCS_UPDATER_SOCK, againMs: env.BCS_LOCK_AGAIN ? Number(env.BCS_LOCK_AGAIN) : undefined });
        const blocked = () => lock.locked() || !agreed();
        svc.onConnect = () => right.resend() || [{ cmd: 'hello', app: APP_VERSION }, { cmd: 'lock', on: blocked() }, Object.assign({ cmd: 'set' }, s)];
        woc.on('change', kick);
        svc.on('status', kick).on('up', kick).on('down', kick);
        lock.on('change', () => { svc.send({ cmd: 'lock', on: blocked() }); if (lock.locked()) mode = 'lock'; else if (mode === 'lock') mode = agreed() ? 'main' : 'risk'; sync(true); kick(); });
        if (lock.locked()) mode = 'lock';
        woc.open();
        svc.connect();
        lock.start();

        /* Send logs to BCS: BCS NAV Map's logs service (socket-activated: connected only while sending) */
        const LOGS_SOCK = env.BCS_WOC_LOGS || '/dev/shm/bcs-nav-map/logs.sock';
        let logs = null, logsState = null, logsTimer = null;
        function sendLogs() {
            if (logsState && logsState.sending) return;
            const extra = ['BCS NAV ' + APP_VERSION, 'settings ' + JSON.stringify(s), woc.statusText(), woc.aaStatusText ? woc.aaStatusText() : '',
                woc.mapText(), woc.mapColoursText(), 'bcs-nav-d ' + JSON.stringify(svc.status || null), 'locked ' + lock.locked(), 'album picture: ' + right.media.coverWhy + ' / ' + (right.artWhy() || 'shown or not wanted'), right.media.coverTrace()].join('\n');
            if (logs) logs.close();
            logsState = { sending: true };
            logs = new LineSocket({ path: LOGS_SOCK, log: log, onMessage: (m) => {
                if (!m || m.ev !== 'state') return;
                if (m.sent || m.send_error) {
                    logsState = { sending: false, code: m.sent || null, error: m.send_error || null };
                    log.info('send logs: ' + (m.sent ? 'sent as ' + m.sent : 'failed: ' + m.send_error));
                    clearTimeout(logsTimer);
                    logs.close();
                    logs = null;
                }
                kick();
            } });
            logs.on('connect', () => logs.send({ cmd: 'send', extra: extra }));
            logs.open();
            clearTimeout(logsTimer);
            logsTimer = setTimeout(() => {
                const reached = logs && logs.connected();
                if (logs) { logs.close(); logs = null; }
                if (logsState && logsState.sending) logsState = { sending: false, error: reached ? 'no answer from BCS' : 'logs service not reachable' };
                kick();
            }, 120000);
            kick();
        }
        function logsLine() {
            if (!logsState) return null;
            if (logsState.sending) return ['Sending logs to BCS…', C.dim];
            if (logsState.code) return ['Logs sent to BCS. Your code: ' + logsState.code, C.green];
            return ['Logs not sent (' + logsState.error + '): check the car\'s internet and try again', C.amber];
        }

        /* the settings: kept in the app, told to bcs-nav-d, and to BCS NAV Map where it is its part */
        function set(key, value) {
            if (s[key] === value) return;
            settings.set(key, value);
            if (key === 'spd_unit') settings.set('spd_max', M.SPD_TOP[value]);
            s = M.clean((k) => settings.get(k));
            right.hpMax = s.hp_max;
            log.info('set ' + key + ' ' + value);
            const o = { cmd: 'set' };
            o[key] = value;
            svc.send(o);
            sync(true);
            kick();
        }
        /* the HUD's size and place: kept here, told to bcs-nav-d and to BCS NAV Map (its HUD map) */
        function setHud(pct, x, y) {
            if (s.hud_pct === pct && s.hud_x === x && s.hud_y === y) return;
            settings.set('hud_pct', pct); settings.set('hud_x', x); settings.set('hud_y', y); settings.set('hud_set', 1);
            s = M.clean((k) => settings.get(k));
            log.info('hud ' + pct + ' ' + x + ',' + y);
            svc.send({ cmd: 'set', hud_pct: s.hud_pct, hud_x: s.hud_x, hud_y: s.hud_y });
            hudAskedAt = 0;
            sync(true);
            kick();
        }
        let hudAskedAt = 0;
        // BCS NAV Map as these settings want it: where the map shows, the turn card's place. Each asked at most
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
                // the HUD map's size and place: BCS NAV Map's own until I first change them here, ours after
                if (woc.canChangeHudSize()) {
                    const w = woc.hudWidth(), at = woc.hudOffset();
                    if (settings.get('hud_set') !== 1 && w !== null && at) {
                        settings.set('hud_pct', w); settings.set('hud_x', at[0]); settings.set('hud_y', at[1]); settings.set('hud_set', 1);
                        s = M.clean((k) => settings.get(k));
                        svc.send({ cmd: 'set', hud_pct: s.hud_pct, hud_x: s.hud_x, hud_y: s.hud_y });
                    } else if (settings.get('hud_set') === 1 && (now || t - hudAskedAt > 1500)) {
                        if (w !== null && w !== s.hud_pct) { hudAskedAt = t; woc.setHudPct(s.hud_pct); }
                        if (at && (at[0] !== s.hud_x || at[1] !== s.hud_y)) { hudAskedAt = t; woc.setHudPos(s.hud_x, s.hud_y); }
                    }
                }
            }
        }
        // the car's speed for bcs-nav-d, every second (video only while it says parked, fresh)
        setInterval(() => {
            try { svc.send({ cmd: 'drive', parked: !parked.moving() }); sync(false); } catch (e) { log.error('tick', e); }
        }, 1000);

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
        function segment(cv, key, x, y, w, cur, enabled, pick) {
            const opts = M.CHOICES[key], h = 56, pad = 5, cw = (w - pad * 2) / opts.length;
            cv.roundRect(x, y, w, h, h / 2, C.box);
            opts.forEach(([v, label], i) => {
                const k = 'set:' + key + ':' + v, bx = Math.round(x + pad + i * cw), bw = Math.round(cw), on = v === cur, f = focused(k);
                if (on || f) cv.roundRect(bx, y + pad, bw, h - pad * 2, (h - pad * 2) / 2, f ? '#ffffff' : enabled ? C.red : '#3a3a3a');
                cv.text(label, bx + bw / 2, y + h / 2 + 9, 25, f ? '#0f0f0f' : on ? '#ffffff' : enabled ? '#cfcfcf' : C.faint, { literal: true, font: on ? 'bold' : undefined, align: 'center' });
                if (enabled) cv.target(bx, y + pad, bw, h - pad * 2, () => { if (pick) pick(v); else set(key, v); kick(); }, k, (h - pad * 2) / 2);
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
            cv.text('NAV', x0 + BCS_LOGO.w + 14, top + 30, 34, '#ffffff', LITB);
            const hl = M.headline({ locked: lock.locked(), agreed: agreed(), service: svc.status, s: s, map: woc.mapText().replace(/^Cluster map: /, '') });
            const tw = cv.textWidth(hl[0], 24, LITB), cw = tw + 64, cx = W - 40 - cw;
            cv.roundRect(cx, top - 4, cw, 44, 22, C.box);
            cv.circle(cx + 26, top + 18, 8, hl[1]);
            cv.text(hl[0], cx + 44, top + 26, 24, '#ffffff', LITB);
        }
        function footer(cv, x0, bottom) {
            const vt = 'v' + APP_VERSION + (svc.status ? ' · bcs-nav-d ' + svc.status.version : '');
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
            const on = M.anyOn(s), mapOn = M.anyMap(s), video = !mapOn && M.anyVideo(s);
            const colW = 620, gap = 60, rx = x0 + colW + gap, rw = W - 40 - rx;
            let y = top + 76;
            const label = (x, yy, t) => cv.text(t, x, yy, 22, C.dim, LIT);
            // left: what each display shows (1.1.0), how big the cluster's map
            label(x0, y, 'Cluster'); segment(cv, 'cluster', x0, y + 12, colW, s.cluster, true);
            y += 98;
            label(x0, y, 'HUD'); segment(cv, 'hud', x0, y + 12, colW, s.hud, true);
            y += 98;
            const sw = 400;
            label(x0, y, 'Size on the cluster'); segment(cv, 'size', x0, y + 12, sw, s.size, s.cluster !== 'off');   // (1.8.3: BCS TUBE's too)
            // 1.8.16: the right side's page: each press the next one; kept, as a BC button press is
            if (s.size !== 'normal' && s.cluster !== 'off') {
                label(x0 + sw + 20, y, 'Right side');
                button(cv, x0 + sw + 20, y + 14, colW - sw - 20, 52, (M.CHOICES.right_page.find((c) => c[0] === right.page) || ['', ''])[1], 'act:right', () => right.next('the app'));
            }
            // the logs (1.6.0: the HUD page's button is in the right column, where it always fits)
            y += 86;
            // 1.8.21: the gauges' tops and the speed's unit (1.8.8: the hp bar's alone, here)
            button(cv, x0 + 320, y, 300, 52, 'Gauges & map', 'go:gauges', () => { mode = 'gauges'; });
            if (y + 52 < bottom - 44) {
                button(cv, x0, y, 300, 52, logsState && logsState.sending ? 'Sending…' : 'Send logs to BCS', 'act:logs', sendLogs);
            }
            // right: the turn card, the status
            // BCS NAV 1.0.2: the turn card always at the top while a route runs, the ETA strip at the bottom: on or off
            let ry = top + 84;
            toggle(cv, 'card', rx, ry, 'Turn card & ETA on the cluster', s.card !== 'off', s.cluster === 'map', () => set('card', s.card === 'off' ? 'top' : 'off'));
            // an example card for 10 s, to see where it lands (BCS NAV Map's on the map; ours on the HUD / full size)
            if (on && !video) button(cv, W - 40 - 200, ry - 4, 200, 52, 'Example', 'act:example', () => { svc.send({ cmd: 'example' }); woc.showTurnCardExample(); });
            ry += 70;
            toggle(cv, 'hud_card', rx, ry, 'Turn card & ETA on the HUD', s.hud_card, s.hud !== 'video' && mapOn, () => set('hud_card', !s.hud_card));
            ry += 70;
            button(cv, rx, ry - 4, 320, 52, 'HUD size & position', 'go:hud', () => { mode = 'hud'; }, true);
            // 1.3.3: BCS NAV off as a whole (other developers' cluster themes can use the cluster); a second press within
            // 4 s turns it off
            if (woc.bcsPower() === 'on') {
                const sure = Date.now() < powerSureUntil;
                button(cv, W - 40 - 200, ry - 4, 200, 52, sure ? 'Press again' : 'Turn off', 'act:poweroff', () => {
                    if (Date.now() < powerSureUntil) { powerSureUntil = 0; woc.setBcsPower(false); }
                    else { powerSureUntil = Date.now() + 4000; setTimeout(kick, 4100); }
                }, sure);
            }
            ry += 70;
            const lines = [];
            lines.push(['CarPlay map: ' + woc.statusText().replace(/^Status: /, ''), C.text]);
            const aa = woc.aaStatusText ? woc.aaStatusText().replace(/^Status: /, '') : '';
            if (aa) lines.push(['Android Auto map: ' + aa, C.text]);
            const reason = woc.mapReason ? woc.mapReason() : '';
            lines.push([woc.mapText(), reason ? C.amber : C.dim]);
            const dl = M.directionsLine(woc.renderStatus && woc.renderStatus.guidance);
            if (dl && on && !video) lines.push([dl[0], dl[1] ? C.amber : C.dim]);
            const advice = on && !video ? M.mapAdvice(reason, svc.status ? svc.status.render === 'up' : null) : '';
            if (advice) lines.push([advice, C.amber]);
            if (svc.status && svc.status.render !== 'up') lines.push(['Cluster renderer (bcs-nav-render): not running', C.amber]);
            const ll = logsLine();
            if (ll) lines.unshift(ll);
            if (!svc.status) lines.push(['BCS cluster service (bcs-nav-d) not running: install it from the BCS Store', C.amber]);
            else {
                if (on && !video) lines.push([M.guideLine(svc.status), C.dim]);
                if (svc.status.full !== 'off' && svc.status.full !== 'live' && svc.status.full !== 'video' && s.size !== 'normal')
                    lines.push([(s.size === 'acc' ? 'ACC: ' : 'Full size: ') + (svc.status.full_reason || svc.status.full), C.amber]);
                const aw = right.artWhy();   // 1.8.1
                if (aw) lines.push(['Album picture: ' + aw, C.amber]);
            }
            lines.slice(0, 6).forEach(([t, c], i) => cv.text(fit(cv, t, 22, rw, LIT), rx, ry + 8 + i * 30, 22, c, LIT));
            // one action where the map needs one
            let ay = ry + 8 + Math.min(6, lines.length) * 30 + 4;
            const act = woc.canRestart() ? ['Restart head unit', 'act:restart', () => woc.requestRestart()]
                : woc.canEnable() ? ['Turn on the CarPlay map', 'act:cp', () => woc.enableMap()]
                    : woc.canEnableAa && woc.canEnableAa() ? ['Turn on the Android Auto map', 'act:aa', () => woc.enableAa()] : null;
            if (act && ay + 56 < bottom - 50) button(cv, rx, ay, Math.min(rw, 420), 56, act[0], act[1], act[2], true);
            // the bottom line: what to know about the choice made
            const room = footer(cv, x0, bottom) - x0;
            const note = M.anyVideo(s) && M.videoLine(svc.status) ? M.videoLine(svc.status)
                : s.cluster === 'map' && s.size === 'full' ? 'Full size: the map fades into the dials. BC button: the next right side.'
                : s.cluster === 'map' && s.size === 'acc' ? 'ACC: the map on the left, BMW\'s assistance view in the middle. BC button: the next right side.'
                    : on ? 'Set Instrument cluster › Central display area to Map view for the map.' : 'BCS NAV is off: the cluster and the HUD show BMW\'s own content.';
            if (note) cv.text(fit(cv, note, 21, room, LIT), x0, bottom - 19, 21, C.dim, LIT);
        }

        // a small round button with a symbol (the HUD page's +, -, arrows)
        // the symbols drawn, not typed (the cluster font has no arrows or minus sign)
        function key(cv, x, y, sz, sym, k, fn, enabled) {
            const f = focused(k), col = f ? '#0f0f0f' : enabled ? '#ffffff' : C.faint;
            const cx = x + sz / 2, cy = y + sz / 2, a = sz * 0.2, t = Math.max(4, Math.round(sz / 14));
            cv.roundRect(x, y, sz, sz, sz / 2, f ? '#ffffff' : enabled ? C.pill : C.box);
            if (sym === 'minus' || sym === 'plus') cv.fillRect(Math.round(cx - a), Math.round(cy - t / 2), Math.round(2 * a), t, col);
            if (sym === 'plus') cv.fillRect(Math.round(cx - t / 2), Math.round(cy - a), t, Math.round(2 * a), col);
            if (sym === 'dot') cv.circle(cx, cy, Math.round(sz / 9), col);
            const tri = { up: [[cx, cy - a], [cx + a, cy + a * 0.7], [cx - a, cy + a * 0.7]], down: [[cx - a, cy - a * 0.7], [cx + a, cy - a * 0.7], [cx, cy + a]],
                left: [[cx - a, cy], [cx + a * 0.7, cy - a], [cx + a * 0.7, cy + a]], right: [[cx - a * 0.7, cy - a], [cx + a, cy], [cx - a * 0.7, cy + a]] }[sym];
            if (tri) cv.quad(tri.concat([tri[0]]), col);   // a triangle: the recorder draws quads
            if (enabled) cv.target(x, y, sz, sz, () => { fn(); kick(); }, k, sz / 2);
        }
        // 1.3.3: BCS NAV turned off as a whole: what that means, and the way back
        let powerSureUntil = 0;
        function drawOff(cv, x0, top, bottom) {
            header(cv, x0, top);
            let y = top + 120;
            cv.text(woc.bcsPowerAsked === 'off' ? 'Turning BCS NAV off…' : 'BCS NAV is turned off', x0, y, 40, '#ffffff', LITB);
            y += 60;
            ['Its map, turn card, HUD card and BCS TUBE picture on the cluster are off, and its services are stopped,',
                'so other cluster themes can use the cluster. CarPlay and Android Auto are as BMW ships them after',
                'the next head-unit restart. It stays off until you turn it on here.'].forEach((t, i) => cv.text(t, x0, y + i * 34, 24, C.dim, LIT));
            y += 3 * 34 + 40;
            button(cv, x0, y, 360, 60, woc.bcsPowerAsked === 'on' ? 'Turning on…' : 'Turn on BCS NAV', 'act:poweron', () => woc.setBcsPower(true), true);
            footer(cv, x0, bottom);
        }

        function drawHud(cv, x0, top, bottom) {
            logo(cv, x0, top);
            cv.text('NAV · HUD', x0 + BCS_LOGO.w + 14, top + 30, 34, '#ffffff', LITB);
            button(cv, W - 40 - 180, top - 6, 180, 52, 'Done', 'hud:done', () => { mode = 'main'; }, true);
            const label = (x, yy, t) => cv.text(t, x, yy, 22, C.dim, LIT);
            // 1.3.2: also with the HUD set to Off while the turn card shows there (all greyed on 1.3.x: "gone")
            const ok = !blocked() && (s.hud !== 'off' || (s.hud_card && s.cluster === 'map'));
            // left: the size
            let y = top + 92;
            const lx = x0, sz = 72;
            label(lx, y, 'Size on the HUD');
            key(cv, lx, y + 16, sz, 'minus', 'hud:smaller', () => setHud(M.hudPctStep(s.hud_pct, -1), s.hud_x, s.hud_y), ok && s.hud_pct !== M.HUD.min);
            cv.roundRect(lx + sz + 16, y + 16, 260, sz, sz / 2, C.box);
            cv.text(M.hudSizeText(s.hud_pct), lx + sz + 16 + 130, y + 16 + sz / 2 + 11, 32, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            key(cv, lx + sz + 16 + 260 + 16, y + 16, sz, 'plus', 'hud:bigger', () => setHud(M.hudPctStep(s.hud_pct, 1), s.hud_x, s.hud_y), ok && s.hud_pct !== M.HUD.max);
            y += 16 + sz + 24;
            button(cv, lx, y, 260, 52, 'Full size', 'hud:standard', () => setHud(M.HUD.standard, s.hud_x, s.hud_y));
            y += 76;
            const keep = woc.hudKeepShown ? woc.hudKeepShown() : null;
            if (keep !== null) toggle(cv, 'hud_keep', lx, y, 'Keep the map over BMW pop-ups', keep, woc.canKeepHud(), () => woc.toggleHudKeep());
            // right: the place (a pad of arrows around Centre)
            const px = x0 + 600, py = top + 108, g = 12;
            label(px, py - 16 + 0, 'Position on the HUD');
            const cx = px + sz + g, cy = py + 10 + sz + g;
            key(cv, cx, py + 10, sz, 'up', 'hud:up', () => { const p = M.hudMove(s.hud_x, s.hud_y, 'up'); setHud(s.hud_pct, p[0], p[1]); }, ok);
            key(cv, px, cy, sz, 'left', 'hud:left', () => { const p = M.hudMove(s.hud_x, s.hud_y, 'left'); setHud(s.hud_pct, p[0], p[1]); }, ok);
            key(cv, cx + sz + g, cy, sz, 'right', 'hud:right', () => { const p = M.hudMove(s.hud_x, s.hud_y, 'right'); setHud(s.hud_pct, p[0], p[1]); }, ok);
            key(cv, cx, cy + sz + g, sz, 'down', 'hud:down', () => { const p = M.hudMove(s.hud_x, s.hud_y, 'down'); setHud(s.hud_pct, p[0], p[1]); }, ok);
            key(cv, cx, cy, sz, 'dot', 'hud:centre', () => setHud(s.hud_pct, 0, 0), ok && (s.hud_x !== 0 || s.hud_y !== 0));
            const tx = px + 3 * sz + 3 * g + 28;
            cv.text(M.hudPosText(s.hud_x, s.hud_y), tx, cy + sz / 2 + 10, 28, '#ffffff', LITB);
            cv.text('10 px a press · the middle button centres it', tx, cy + sz / 2 + 46, 21, C.dim, LIT);
            // what it changes
            const room = footer(cv, x0, bottom) - x0;
            const note = !ok ? 'BCS NAV is off: turn on Phone map or BCS TUBE to see the HUD change.'
                : s.hud === 'off' ? 'Moves the turn card and ETA on the HUD (bottom right by default). With HUD on Phone map or BCS TUBE, those too.'
                    : 'Changes the phone map, BCS TUBE and the turn card on the HUD, at once.';
            cv.text(fit(cv, note, 21, room, LIT), x0, bottom - 19, 21, C.dim, LIT);
        }

        /* 1.8.21: the power page's gauges: the speed's top and unit, the hp bar's top */
        function drawGauges(cv, x0, top, bottom) {
            logo(cv, x0, top);
            cv.text('NAV · Gauges & map', x0 + BCS_LOGO.w + 14, top + 30, 34, '#ffffff', LITB);
            button(cv, W - 40 - 180, top - 6, 180, 52, 'Done', 'gauges:done', () => { mode = 'main'; }, true);
            const w = W - 40 - x0;
            [['Speed unit', 'spd_unit', 400], ['Speed gauge goes up to (' + s.spd_unit + ')', 'spd_max', w], ['Power gauge goes up to', 'hp_max', w]].forEach((q, i) => {
                const y = top + 84 + i * 104;
                cv.text(q[0], x0, y, 22, C.dim, LIT);
                segment(cv, q[1], x0, y + 12, q[2], s[q[1]], true);
            });
            // 1.8.39: day or night of the phone's map on the cluster, at once
            const mc = woc.mapColours(), mx = x0 + 460;
            cv.text('CarPlay map on the cluster' + (mc === null ? ' (once CarPlay has started with this version)' : ''), mx, top + 84, 22, C.dim, LIT);
            segment(cv, 'map_colours', mx, top + 96, 520, mc, mc !== null, (v) => woc.setMapColours(v));
            const room = footer(cv, x0, bottom) - x0;
            cv.text(fit(cv, 'For the Power page in Full size. Colours follow the driving mode: Comfort red-orange, Sport red, Eco blue.', 21, room, LIT), x0, bottom - 19, 21, C.dim, LIT);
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
            cv.text(lock.text('BCS NAV')[0], mid, cy + 128, 38, '#ffffff', { literal: true, font: 'bold', align: 'center' });
            cv.text(lock.text('BCS NAV')[1], mid, cy + 174, 26, C.dim, { literal: true, align: 'center' });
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
            else if (woc.bcsPower() === 'off' || woc.bcsPowerAsked === 'on') drawOff(cv, x0, top, bottom);   // 1.3.3
            else if (mode === 'hud') drawHud(cv, x0, top, bottom);
            else if (mode === 'gauges') drawGauges(cv, x0, top, bottom);
            else drawMain(cv, x0, top, bottom);
            last = cv;
            return ui.image('VIEW_GFX', cv);
        }
        let last = null;
        setInterval(() => { dirty = true; }, 1000);   // the status lines move on their own
        viewLoop = ctx.loop('VIEW', 4, render);
        log.info('BCS NAV ' + APP_VERSION + ' started: ' + JSON.stringify(s) + (agreed() ? '' : ' (disclaimer not agreed yet)'));
    },
});
