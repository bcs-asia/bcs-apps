'use strict';
/* BCS MGU Simulator - the instrument cluster (Kombi, 12.3" 1920 x 720) and the head-up display, drawn from the
 * simulated car. Two looks: iDrive 7 (Live Cockpit Professional: speed and rev dials, the centre between them) and
 * iDrive 8 (the curved display's driver side: bars, a wide centre). The centre shows a turn card, a map, a full-screen
 * map (the speed and the right-hand info stay), media, the CID's picture (video on the cluster) or a web page.
 * Stand-ins for layout and design checks: not BMW's own graphics. */
(function () {
    const MODE = {
        eco: { a: '#2fb7ff', b: '#0d5f8a', name: 'ECO PRO' },
        comfort: { a: '#d9e3f0', b: '#3f6fb5', name: 'COMFORT' },
        sport: { a: '#ff2a3d', b: '#8a0c18', name: 'SPORT' },
        sportplus: { a: '#ff2a3d', b: '#b0101e', name: 'SPORT+' },
    };
    const NAV = {
        bmw: { name: 'BMW Maps', route: '#2f8bff', bg: ['#0d1420', '#111a29'], road: '#2a3448', road2: '#1d2636', card: '#0b111b', accent: '#2f8bff' },
        waze: { name: 'Waze', route: '#3fc1ff', bg: ['#e9eef3', '#dfe6ee'], road: '#ffffff', road2: '#cfd8e2', card: '#33ccff', accent: '#1a1a1a' },
        google: { name: 'Google Maps', route: '#4285f4', bg: ['#1f2328', '#262b31'], road: '#3b424c', road2: '#2c3239', card: '#0f6e3f', accent: '#ffffff' },
    };
    const pos = { x: 0, y: 0 };
    let mapT = performance.now();

    const fmtDist = (m) => m >= 1000 ? (m / 1000).toFixed(m >= 10000 ? 0 : 1) + ' km' : (m >= 100 ? Math.round(m / 10) * 10 : Math.max(0, Math.round(m))) + ' m';
    const clock = () => new Date().toTimeString().slice(0, 5);
    const font = (px, w) => (w || 500) + ' ' + px + 'px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

    /* ---- shared pieces ---- */
    function maneuver(c, m, x, y, size, col, exit) {
        c.save(); c.translate(x, y); c.scale(size / 100, size / 100);
        c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 13; c.lineCap = 'round'; c.lineJoin = 'round';
        const head = (hx, hy, ang) => { c.save(); c.translate(hx, hy); c.rotate(ang); c.beginPath(); c.moveTo(0, -18); c.lineTo(20, 8); c.lineTo(-20, 8); c.closePath(); c.fill(); c.restore(); };
        c.beginPath();
        if (m === 'right' || m === 'left' || m === 'exit-right' || m === 'exit-left') {
            const s = m.indexOf('left') >= 0 ? -1 : 1, slip = m.indexOf('exit') === 0;
            c.moveTo(0, 45); c.lineTo(0, slip ? -5 : 0);
            if (slip) { c.lineTo(s * 26, -30); c.stroke(); head(s * 30, -36, s * Math.PI / 4); }
            else { c.quadraticCurveTo(0, -20, s * 20, -20); c.lineTo(s * 28, -20); c.stroke(); head(s * 34, -20, s * Math.PI / 2); }
        } else if (m === 'roundabout') {
            c.lineWidth = 9; c.arc(0, -4, 22, 0, Math.PI * 2); c.stroke();
            c.lineWidth = 13; c.beginPath(); c.moveTo(0, 45); c.lineTo(0, 18); c.stroke();
            const a = -Math.PI / 2 + ((exit || 2) - 2) * Math.PI / 2;
            c.beginPath(); c.moveTo(Math.cos(a) * 22, -4 + Math.sin(a) * 22); c.lineTo(Math.cos(a) * 40, -4 + Math.sin(a) * 40); c.stroke();
            head(Math.cos(a) * 44, -4 + Math.sin(a) * 44, a + Math.PI / 2);
            c.font = font(26, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(exit || 2), 0, -4);
        } else if (m === 'uturn') {
            c.moveTo(14, 45); c.lineTo(14, -10); c.arc(-6, -10, 20, 0, Math.PI, true); c.lineTo(-26, 10); c.stroke(); head(-26, 18, Math.PI);
        } else if (m === 'arrive') {
            c.lineWidth = 0; c.beginPath(); c.arc(0, -10, 26, Math.PI, 0); c.lineTo(0, 45); c.closePath(); c.fill();
            c.fillStyle = '#000'; c.beginPath(); c.arc(0, -10, 10, 0, Math.PI * 2); c.fill();
        } else { c.moveTo(0, 45); c.lineTo(0, -22); c.stroke(); head(0, -30, 0); }
        c.restore();
    }
    function limitSign(c, x, y, r, v) {
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill();
        c.lineWidth = r * 0.2; c.strokeStyle = '#d8001c'; c.beginPath(); c.arc(x, y, r * 0.88, 0, Math.PI * 2); c.stroke();
        c.fillStyle = '#111'; c.font = font(r * 0.85, 700); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(v), x, y + r * 0.04);
    }
    /** a procedural street map moving with the car, the route ahead drawn in the provider's colour */
    function map(c, x, y, w, h, v, nav, opts) {
        const st = NAV[nav.src] || NAV.bmw, night = !v.day;
        const now = performance.now(), dt = Math.min(0.1, (now - mapT) / 1000); mapT = now;
        const rad = v.heading * Math.PI / 180, ms = Math.abs(v.speed) / 3.6 * dt * 6;
        pos.x += Math.sin(rad) * ms; pos.y -= Math.cos(rad) * ms;
        c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
        const g = c.createLinearGradient(0, y, 0, y + h);
        const bg = nav.src === 'waze' && night ? ['#1c2633', '#222d3c'] : st.bg;
        g.addColorStop(0, bg[0]); g.addColorStop(1, bg[1]); c.fillStyle = g; c.fillRect(x, y, w, h);
        const cx = x + w / 2, cy = y + h * (opts && opts.full ? 0.72 : 0.7);
        c.translate(cx, cy);
        // a tilted (3D-ish) view: squash the y axis
        c.scale(1, 0.62); c.rotate(-rad);
        const cell = 260, ox = ((pos.x % cell) + cell) % cell, oy = ((pos.y % cell) + cell) % cell;
        const span = Math.max(w, h) * 1.8;
        c.strokeStyle = nav.src === 'waze' && night ? '#3a4a5e' : st.road2; c.lineWidth = 9;
        for (let k = -span; k <= span; k += cell) {
            c.beginPath(); c.moveTo(k - ox, -span); c.lineTo(k - ox, span); c.stroke();
            c.beginPath(); c.moveTo(-span, k - oy); c.lineTo(span, k - oy); c.stroke();
        }
        c.strokeStyle = nav.src === 'waze' && night ? '#56667c' : st.road; c.lineWidth = 22;
        c.beginPath(); c.moveTo(-ox + cell, -span); c.lineTo(-ox + cell, span); c.stroke();
        c.beginPath(); c.moveTo(-span, -oy); c.lineTo(span, -oy); c.stroke();
        c.restore();
        // the route ahead and its turn (screen space, over the tilted map)
        if (nav.src !== 'off' && !nav.done) {
            const step = window.Vehicle.step();
            const ahead = Math.min(h * 0.62, 40 + nav.left / 4), turnY = cy - ahead;
            const dir = /left/.test(step.m) ? -1 : /right/.test(step.m) ? 1 : 0;
            c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
            c.strokeStyle = '#0006'; c.lineWidth = 26;
            const path = () => { c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, turnY); if (dir) c.lineTo(cx + dir * w * 0.4, turnY - 30); else c.lineTo(cx, y); };
            path(); c.stroke();
            c.strokeStyle = st.route; c.lineWidth = 16; path(); c.stroke();
            c.restore();
        }
        // the car
        c.save(); c.translate(cx, cy);
        c.fillStyle = '#ffffff'; c.strokeStyle = st.route; c.lineWidth = 4;
        c.beginPath(); c.moveTo(0, -22); c.lineTo(15, 16); c.lineTo(0, 8); c.lineTo(-15, 16); c.closePath(); c.fill(); c.stroke();
        c.restore();
        c.restore();
    }
    function turnCard(c, x, y, w, h, v, nav, compact) {
        const st = NAV[nav.src] || NAV.bmw, step = window.Vehicle.step(), rem = window.Vehicle.remaining();
        const waze = nav.src === 'waze';
        c.save();
        c.fillStyle = waze ? '#33ccff' : nav.src === 'google' ? '#0f6e3f' : 'rgba(11,17,27,.92)';
        round(c, x, y, w, h, 22); c.fill();
        const fg = waze ? '#111' : '#fff';
        maneuver(c, nav.done ? 'arrive' : step.m, x + h * 0.5, y + h * 0.52, h * 0.78, fg, step.exit);
        c.fillStyle = fg; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
        c.font = font(compact ? h * 0.34 : h * 0.3, 700);
        c.fillText(nav.done ? 'Arrived' : fmtDist(nav.left), x + h * 1.02, y + h * 0.42);
        c.font = font(compact ? h * 0.2 : h * 0.17, 500);
        c.globalAlpha = 0.85; c.fillText(fit(c, step.st, w - h * 1.1), x + h * 1.02, y + h * 0.7);
        if (!compact) { c.font = font(h * 0.13, 500); c.globalAlpha = 0.7; c.fillText(st.name + '  ·  ' + fmtDist(rem.m) + '  ·  ETA ' + rem.eta, x + h * 1.02, y + h * 0.9); }
        c.restore();
    }
    function mediaCard(c, x, y, w, h, v) {
        c.save(); c.fillStyle = 'rgba(14,16,22,.9)'; round(c, x, y, w, h, 20); c.fill();
        const a = h * 0.7, ax = x + h * 0.15, ay = y + h * 0.15;
        const g = c.createLinearGradient(ax, ay, ax + a, ay + a); g.addColorStop(0, '#e1062c'); g.addColorStop(1, '#3a0610');
        c.fillStyle = g; round(c, ax, ay, a, a, 12); c.fill();
        c.fillStyle = '#fff'; c.beginPath(); c.moveTo(ax + a * 0.4, ay + a * 0.3); c.lineTo(ax + a * 0.72, ay + a * 0.5); c.lineTo(ax + a * 0.4, ay + a * 0.7); c.fill();
        c.textAlign = 'left'; c.fillStyle = '#fff'; c.font = font(h * 0.2, 700); c.fillText(fit(c, v.media.title, w - a - h * 0.5), ax + a + h * 0.2, y + h * 0.42);
        c.fillStyle = '#9aa3b2'; c.font = font(h * 0.15, 500); c.fillText(v.media.artist, ax + a + h * 0.2, y + h * 0.65);
        c.fillStyle = '#333a46'; c.fillRect(ax + a + h * 0.2, y + h * 0.78, w - a - h * 0.55, 5);
        c.fillStyle = '#e1062c'; c.fillRect(ax + a + h * 0.2, y + h * 0.78, (w - a - h * 0.55) * v.media.pct, 5);
        c.restore();
    }
    function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
    function fit(c, s, w) { s = String(s || ''); if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }
    function gearText(v) { return v.gear === 'M' ? 'M' + v.mGear : v.gear === 'D' ? (v.mode === 'sport' || v.mode === 'sportplus' ? 'S' : 'D') + v.mGear : v.gear; }

    /** the centre area (Kombi px): where the centre content and a web page go */
    function centre(style, mode) {
        if (mode === 'fullmap' || mode === 'web-full') return { x: 0, y: 0, w: 1920, h: 720 };
        return style === 'id8' ? { x: 560, y: 70, w: 800, h: 520 } : { x: 640, y: 90, w: 640, h: 470 };
    }

    function centreContent(c, r, v, nav, kmode, opts) {
        if (kmode === 'map' || kmode === 'fullmap') {
            map(c, r.x, r.y, r.w, r.h, v, nav, { full: kmode === 'fullmap' });
            if (nav.src !== 'off' && kmode === 'fullmap') turnCard(c, r.x + r.w / 2 - 380, r.y + 24, 760, 150, v, nav, true);
            if (nav.src !== 'off' && kmode === 'map') turnCard(c, r.x + 16, r.y + 14, r.w - 32, 112, v, nav, true);
            if (kmode === 'map' && !opts.id8) { const gr = c.createRadialGradient(r.x + r.w / 2, r.y + r.h / 2, r.w * 0.3, r.x + r.w / 2, r.y + r.h / 2, r.w * 0.62); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,.8)'); c.fillStyle = gr; c.fillRect(r.x, r.y, r.w, r.h); }
        } else if (kmode === 'nav') {
            if (nav.src === 'off') { c.fillStyle = '#5b6475'; c.font = font(30); c.textAlign = 'center'; c.fillText('Navigation off', r.x + r.w / 2, r.y + r.h / 2); }
            else turnCard(c, r.x + 20, r.y + r.h / 2 - 110, r.w - 40, 220, v, nav);
        } else if (kmode === 'media') mediaCard(c, r.x + 20, r.y + r.h / 2 - 90, r.w - 40, 180, v);
        else if (kmode === 'mirror') {
            const img = opts.mirror;
            c.fillStyle = '#000'; c.fillRect(r.x, r.y, r.w, r.h);
            if (img && img.width) {
                const k = Math.min(r.w / img.width, r.h / img.height), w = img.width * k, h = img.height * k;
                c.drawImage(img, r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h);
            } else { c.fillStyle = '#5b6475'; c.font = font(26); c.textAlign = 'center'; c.fillText('No CID picture (start an app)', r.x + r.w / 2, r.y + r.h / 2); }
        }
        // (web: an iframe over this rect, app.js)
    }

    /* ---- iDrive 7 Live Cockpit Professional ---- */
    function dial(c, cx, cy, R, a0, a1, frac, col, ticks, labels, mirror) {
        c.save();
        c.lineCap = 'butt';
        c.strokeStyle = '#1b1f27'; c.lineWidth = 26; c.beginPath(); c.arc(cx, cy, R, a0, a1, mirror); c.stroke();
        const aV = a0 + (a1 - a0) * Math.max(0, Math.min(1, frac));
        const g = c.createLinearGradient(cx - R, cy, cx + R, cy); g.addColorStop(0, col.b); g.addColorStop(1, col.a);
        c.strokeStyle = g; c.lineWidth = 26; c.beginPath(); c.arc(cx, cy, R, a0, aV, mirror); c.stroke();
        c.shadowColor = col.a; c.shadowBlur = 20; c.strokeStyle = '#fff'; c.lineWidth = 6;
        c.beginPath(); c.moveTo(cx + Math.cos(aV) * (R - 40), cy + Math.sin(aV) * (R - 40)); c.lineTo(cx + Math.cos(aV) * (R + 16), cy + Math.sin(aV) * (R + 16)); c.stroke();
        c.shadowBlur = 0;
        c.fillStyle = '#c9ced8'; c.strokeStyle = '#6c7382'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font(26, 500);
        for (let k = 0; k <= ticks; k++) {
            const a = a0 + (a1 - a0) * k / ticks, big = labels[k] !== undefined;
            c.lineWidth = big ? 4 : 2;
            c.beginPath(); c.moveTo(cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22)); c.lineTo(cx + Math.cos(a) * (R - (big ? 48 : 36)), cy + Math.sin(a) * (R - (big ? 48 : 36))); c.stroke();
            if (big && labels[k] !== '') c.fillText(labels[k], cx + Math.cos(a) * (R - 78), cy + Math.sin(a) * (R - 78));
        }
        c.restore();
    }
    function drawId7(c, v, nav, o) {
        const col = MODE[v.mode] || MODE.comfort, full = o.kmode === 'fullmap' || o.kmode === 'web-full';
        c.fillStyle = '#000'; c.fillRect(0, 0, 1920, 720);
        if (full) centreContent(c, centre('id7', 'fullmap'), v, nav, o.kmode === 'web-full' ? 'web' : 'fullmap', o);
        else {
            const gg = c.createRadialGradient(960, 360, 200, 960, 360, 1100); gg.addColorStop(0, '#0b0e14'); gg.addColorStop(1, '#000'); c.fillStyle = gg; c.fillRect(0, 0, 1920, 720);
        }
        if (!full) {
            // speed (left) and revs (right): the dials sweep up from the bottom
            const sMax = v.mode === 'sport' || v.mode === 'sportplus' ? 300 : 260;
            const sl = {}; for (let k = 0; k <= sMax / 20; k++) sl[k] = k % 2 === 0 ? String(k * 20) : '';
            dial(c, 330, 380, 300, Math.PI * 0.72, Math.PI * 1.98, Math.abs(v.speed) / sMax, col, sMax / 20, sl, false);
            const rl = {}; for (let k = 0; k <= 8; k++) rl[k] = String(k);
            dial(c, 1590, 380, 300, Math.PI * 0.28, -Math.PI * 0.98, v.rpm / 8000, v.rpm > 6500 ? MODE.sport : col, 8, rl, true);
            // redline
            c.strokeStyle = '#d8001c'; c.lineWidth = 8; c.beginPath(); c.arc(1590, 380, 270, Math.PI * 0.28 + (-Math.PI * 0.98 - Math.PI * 0.28) * (6.5 / 8), -Math.PI * 0.98, true); c.stroke();
        }
        // speed digits and gear
        c.textAlign = 'center'; c.textBaseline = 'alphabetic';
        if (full) {
            c.fillStyle = 'rgba(0,0,0,.55)'; round(c, 30, 200, 330, 300, 30); c.fill(); round(c, 1560, 200, 330, 300, 30); c.fill();
        }
        c.fillStyle = '#fff'; c.font = font(full ? 120 : 150, 600); c.fillText(String(Math.round(Math.abs(v.speed))), full ? 195 : 330, full ? 410 : 420);
        c.fillStyle = '#8c94a3'; c.font = font(30); c.fillText('km/h', full ? 195 : 330, full ? 455 : 470);
        if (v.limit) limitSign(c, full ? 195 : 330, full ? 250 : 600, full ? 34 : 42, v.limit);
        c.fillStyle = v.gear === 'M' || v.mode === 'sport' || v.mode === 'sportplus' ? col.a : '#fff';
        c.font = font(full ? 110 : 140, 600); c.fillText(gearText(v), full ? 1725 : 1590, full ? 380 : 430);
        if (full) {
            // the right-hand info stays: media
            c.font = font(24); c.fillStyle = '#c9ced8'; c.fillText(fit(c, v.media.title, 280), 1725, 440);
            c.fillStyle = '#8c94a3'; c.font = font(20); c.fillText(v.media.artist, 1725, 470);
        } else {
            c.fillStyle = '#8c94a3'; c.font = font(28); c.fillText(Math.round(v.rpm) + ' rpm', 1590, 610);
        }
        // the centre
        if (!full) centreContent(c, centre('id7', o.kmode), v, nav, o.kmode, o);
        // bottom line
        c.fillStyle = '#9aa3b2'; c.font = font(28, 500); c.textBaseline = 'alphabetic';
        c.textAlign = 'left'; c.fillText(clock() + '   ' + v.outside + ' °C', 560, 694);
        c.textAlign = 'right'; c.fillText(Math.round(v.fuel * 7.2) + ' km  ·  ' + Math.floor(v.odo).toLocaleString() + ' km', 1360, 694);
        c.textAlign = 'center'; c.fillStyle = col.a; c.font = font(24, 700); c.fillText(col.name, 960, 650);
    }

    /* ---- iDrive 8 curved display, driver side ---- */
    function drawId8(c, v, nav, o) {
        const col = MODE[v.mode] || MODE.comfort, full = o.kmode === 'fullmap' || o.kmode === 'web-full';
        const bg = c.createLinearGradient(0, 0, 1920, 0); bg.addColorStop(0, '#05070b'); bg.addColorStop(1, '#0a0d13');
        c.fillStyle = bg; c.fillRect(0, 0, 1920, 720);
        if (full) centreContent(c, centre('id8', 'fullmap'), v, nav, o.kmode === 'web-full' ? 'web' : 'fullmap', o);
        else {
            const r = centre('id8', o.kmode);
            centreContent(c, r, v, nav, o.kmode, Object.assign({ id8: true }, o));
            // the centre fades into the glass at its sides and bottom
            [[r.x, r.x + 140, '#05070b'], [r.x + r.w, r.x + r.w - 140, '#0a0d13']].forEach(([a, b, col]) => {
                const g = c.createLinearGradient(a, 0, b, 0); g.addColorStop(0, col); g.addColorStop(1, col + '00');
                c.fillStyle = g; c.fillRect(Math.min(a, b), r.y, 140, r.h);
            });
            const gb = c.createLinearGradient(0, r.y + r.h - 120, 0, r.y + r.h); gb.addColorStop(0, '#080a1000'); gb.addColorStop(1, '#080a10');
            c.fillStyle = gb; c.fillRect(r.x, r.y + r.h - 120, r.w, 120);
        }
        // speed: left, a sloped bar under the digits
        const sMax = 300, sp = Math.abs(v.speed);
        c.save();
        if (full) { c.fillStyle = 'rgba(0,0,0,.55)'; round(c, 30, 170, 470, 380, 30); c.fill(); round(c, 1420, 170, 470, 380, 30); c.fill(); }
        c.textAlign = 'left'; c.fillStyle = '#fff'; c.font = font(170, 300); c.fillText(String(Math.round(sp)), 80, 380);
        c.fillStyle = '#8c94a3'; c.font = font(30); c.fillText('km/h', 86, 430);
        c.strokeStyle = '#1b1f27'; c.lineWidth = 12; c.lineCap = 'round';
        c.beginPath(); c.moveTo(80, 490); c.lineTo(500, 470); c.stroke();
        const g = c.createLinearGradient(80, 0, 500, 0); g.addColorStop(0, col.b); g.addColorStop(1, col.a);
        c.strokeStyle = g; c.beginPath(); c.moveTo(80, 490); c.lineTo(80 + 420 * Math.min(1, sp / sMax), 490 - 20 * Math.min(1, sp / sMax)); c.stroke();
        if (v.limit) limitSign(c, 420, 270, 40, v.limit);
        // revs and gear: right
        c.textAlign = 'right'; c.fillStyle = v.gear === 'M' || /sport/.test(v.mode) ? col.a : '#fff'; c.font = font(150, 400); c.fillText(gearText(v), 1840, 380);
        c.fillStyle = '#8c94a3'; c.font = font(28); c.fillText(Math.round(v.rpm) + ' rpm', 1840, 445);
        c.strokeStyle = '#1b1f27'; c.beginPath(); c.moveTo(1420, 470); c.lineTo(1840, 490); c.stroke();
        const rg = c.createLinearGradient(1420, 0, 1840, 0); rg.addColorStop(0, col.b); rg.addColorStop(1, v.rpm > 6500 ? '#ff2a3d' : col.a);
        c.strokeStyle = rg; c.beginPath(); c.moveTo(1420, 470); c.lineTo(1420 + 420 * Math.min(1, v.rpm / 7500), 470 + 20 * Math.min(1, v.rpm / 7500)); c.stroke();
        if (full) { c.textAlign = 'right'; c.font = font(24); c.fillStyle = '#c9ced8'; c.fillText(fit(c, v.media.title, 400), 1840, 250); }
        c.restore();
        // the top line
        c.fillStyle = '#9aa3b2'; c.font = font(28, 500); c.textAlign = 'left'; c.fillText(clock(), 80, 70);
        c.textAlign = 'right'; c.fillText(v.outside + ' °C   ' + Math.round(v.fuel * 7.2) + ' km', 1840, 70);
        c.textAlign = 'center'; c.fillStyle = col.a; c.font = font(24, 700); c.fillText(col.name, 960, 690);
    }

    /* ---- HUD ---- */
    function drawHud(c, v, nav, o) {
        const W = 1200, H = 400;
        c.clearRect(0, 0, W, H);
        if (o.hmode === 'off' || o.hmode === 'web') return;
        const col = MODE[v.mode] || MODE.comfort;
        const glow = (fn) => { c.save(); c.shadowColor = 'rgba(160,220,255,.6)'; c.shadowBlur = 14; fn(); c.restore(); };
        const fg = v.day ? '#ffffff' : '#cfe7ff';
        c.textBaseline = 'alphabetic';
        glow(() => {
            c.fillStyle = fg; c.textAlign = 'center'; c.font = font(150, 500); c.fillText(String(Math.round(Math.abs(v.speed))), 330, 250);
            c.font = font(30); c.fillStyle = '#a9c4dd'; c.fillText('km/h', 330, 300);
        });
        if (v.limit) limitSign(c, 120, 200, 56, v.limit);
        if (o.hmode === 'sport') {
            // revs as a bar with the shift light
            const f = Math.min(1, v.rpm / 7000);
            c.fillStyle = '#1d2733'; c.fillRect(560, 140, 520, 34);
            const g = c.createLinearGradient(560, 0, 1080, 0); g.addColorStop(0, '#2bd17e'); g.addColorStop(0.7, '#f5b301'); g.addColorStop(1, '#ff2a3d');
            c.fillStyle = g; c.fillRect(560, 140, 520 * f, 34);
            if (v.rpm > 6300) { c.fillStyle = '#ff2a3d'; c.fillRect(560, 100, 520, 18); }
            c.fillStyle = col.a; c.font = font(110, 600); c.textAlign = 'center'; c.fillText(gearText(v), 820, 300);
        } else if (nav.src !== 'off' && (o.hmode === 'nav' || o.hmode === 'std')) {
            const step = window.Vehicle.step();
            glow(() => {
                maneuver(c, nav.done ? 'arrive' : step.m, 720, 190, o.hmode === 'nav' ? 190 : 150, fg, step.exit);
                c.fillStyle = fg; c.textAlign = 'left'; c.font = font(o.hmode === 'nav' ? 64 : 54, 600); c.fillText(nav.done ? 'Arrived' : fmtDist(nav.left), 840, 200);
                c.font = font(30); c.fillStyle = '#a9c4dd'; c.fillText(fit(c, step.st, 340), 840, 250);
                if (o.hmode === 'nav') { const r = window.Vehicle.remaining(); c.fillText('ETA ' + r.eta, 840, 295); }
            });
        } else {
            c.fillStyle = col.a; c.font = font(90, 600); c.textAlign = 'center'; c.fillText(gearText(v), 820, 250);
        }
    }

    window.Kombi = { drawId7, drawId8, drawHud, centre, NAV, MODE };
})();
