'use strict';
/* BCS MGU Simulator - the browser side: the CID (the app's frames from the simulator, the HMI around them, touch),
 * the Kombi and HUD (kombi.js), the iDrive controller, the panels. */
(function () {
    const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
    const post = (url, o) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o || {}) })
        .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.statusText); return j; });
    const toast = (s, bad) => { const t = $('#toast'); t.textContent = s; t.className = 'toast show' + (bad ? ' bad' : ''); clearTimeout(t.tm); t.tm = setTimeout(() => { t.className = 'toast'; }, 3200); };
    const V = window.Vehicle, K = window.Kombi;

    const st = { state: null, frame: null, img: null, imgOk: false, apps: [], claims: [], view: 'cockpit', kmode: 'nav', hmode: 'std', web: {}, frameMs: 0, fps: [] };
    const cid = $('#cid'), cctx = cid.getContext('2d');
    const kombi = $('#kombi'), kctx = kombi.getContext('2d');
    const hud = $('#hud'), hctx = hud.getContext('2d');
    kombi.width = 1920; kombi.height = 720; hud.width = 1200; hud.height = 400;

    /* ---------------- events from the simulator ---------------- */
    function connect() {
        const es = new EventSource('/api/events');
        es.onopen = () => $('#conn').className = 'dot ok';
        es.onerror = () => $('#conn').className = 'dot bad';
        es.addEventListener('state', (e) => setState(JSON.parse(e.data)));
        es.addEventListener('frame', (e) => onFrame(JSON.parse(e.data)));
        es.addEventListener('log', (e) => addLog(JSON.parse(e.data)));
        es.addEventListener('logs', (e) => JSON.parse(e.data).forEach(addLog));
        es.addEventListener('settings', (e) => { if (st.state) { st.state.settings = JSON.parse(e.data); renderSettings(); } });
        es.addEventListener('renderer', (e) => { if (st.state) { st.state.renderer = JSON.parse(e.data); renderRenderer(); } });
        es.addEventListener('claims', (e) => { st.claims = JSON.parse(e.data); });
        es.addEventListener('focus', (e) => { if (st.state) st.state.focus = JSON.parse(e.data); renderButtons(); });
    }
    function setState(s) {
        const carChanged = !st.state || st.state.car !== s.car;
        st.state = s;
        if (carChanged) layoutCar();
        $('#carSeg').innerHTML = s.profiles.map((p) => '<button data-car="' + p.key + '" class="' + (p.key === s.car ? 'on' : '') + '" title="' + p.name + '">' + p.key + '</button>').join('');
        $('#appStatus').textContent = s.app ? (s.running ? '▶ ' : '■ ') + s.app.title + ' ' + (s.app.version || '') + (s.screens && s.screens.length ? '  ·  ' + s.screens[s.screens.length - 1] : s.running ? '  ·  in the background' : '') : 'No app running';
        if (!s.running) { st.frame = null; }
        renderApps(); renderSettings(); renderButtons(); renderRenderer();
    }
    function onFrame(f) {
        if (f.hidden || !f.png) { st.frame = null; return; }
        const img = new Image();
        img.onload = () => { st.frame = f; st.img = img; st.imgOk = true; };
        img.src = 'data:image/png;base64,' + f.png;
        st.fps.push(performance.now()); if (st.fps.length > 20) st.fps.shift();
        st.frameMs = f.ms || 0;
    }

    /* ---------------- the CID ---------------- */
    function layoutCar() {
        const p = st.state.profile;
        cid.width = p.cid.screen.w; cid.height = p.cid.screen.h;
        $('#cidLabel').textContent = 'CID ' + p.cid.inch + '"  ' + p.cid.screen.w + '×' + p.cid.screen.h;
        $('#kombiLabel').textContent = 'Kombi ' + p.kombi.inch + '"  1920×720';
        $('#cockpit').classList.toggle('id8', p.hmi === 'ID8');
        positionWeb();
    }
    const appTiles = () => st.apps.filter((a) => !a.hmi || a.hmi === st.state.car);
    let homeTiles = [];
    function drawCid() {
        if (!st.state) return;
        const p = st.state.profile, W = cid.width, H = cid.height, c = cctx, id8 = p.hmi === 'ID8';
        const v = V.state, night = !v.day;
        c.fillStyle = night ? '#05070a' : '#0a0d12'; c.fillRect(0, 0, W, H);
        const shown = st.state.running && st.frame && st.imgOk && st.state.screens && st.state.screens.length;
        if (!shown) drawHome(c, W, H, id8);
        if (id8) drawId8Chrome(c, W, H);
        else if (shown) drawId7Column(c, H);
        if (shown) {
            const f = st.frame, pl = f.place;
            c.drawImage(st.img, pl.x, pl.y, pl.w, pl.h);
            // video stand-ins: the picture plays on the car's decoder, not here
            (f.videos || []).forEach((r) => {
                const x = pl.x + r[0], y = pl.y + r[1], t = performance.now() / 1000;
                const g = c.createLinearGradient(x, y, x + r[2], y + r[3]);
                g.addColorStop(0, 'hsl(' + ((t * 20) % 360) + ',45%,22%)'); g.addColorStop(1, 'hsl(' + ((t * 20 + 120) % 360) + ',45%,14%)');
                c.fillStyle = g; c.fillRect(x, y, r[2], r[3]);
                c.fillStyle = '#ffffffcc'; c.font = '600 ' + Math.max(18, r[3] / 14) + 'px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
                c.fillText('▶  VIDEO  ' + r[2] + '×' + r[3], x + r[2] / 2, y + r[3] / 2 - r[3] / 20);
                c.font = '400 ' + Math.max(14, r[3] / 24) + 'px system-ui'; c.fillStyle = '#ffffff88';
                c.fillText('(the picture plays on the car: ytdec)', x + r[2] / 2, y + r[3] / 2 + r[3] / 14);
            });
            if ($('#showClaims').checked) {
                c.save(); c.strokeStyle = '#2bd17e'; c.fillStyle = '#2bd17e22'; c.lineWidth = 3;
                st.claims.forEach((r) => { if (!(r.w > 0 && r.h > 0)) return; const x = pl.x + (pl.ox || 0) + r.x * pl.scale, y = pl.y + (pl.oy || 0) + r.y * pl.scale; c.fillRect(x, y, r.w * pl.scale, r.h * pl.scale); c.strokeRect(x, y, r.w * pl.scale, r.h * pl.scale); });
                c.restore();
            }
            if ($('#showFps').checked) {
                const n = st.fps.length, fps = n > 1 ? (n - 1) / ((st.fps[n - 1] - st.fps[0]) / 1000) : 0;
                c.fillStyle = '#000a'; c.fillRect(W - 250, H - 44, 240, 34);
                c.fillStyle = '#9aa3b2'; c.font = '500 20px ui-monospace, monospace'; c.textAlign = 'right'; c.textBaseline = 'middle';
                c.fillText(fps.toFixed(1) + ' fps  ' + st.frameMs + ' ms/frame', W - 20, H - 27);
            }
        }
    }
    function tile(c, x, y, w, h, title, sub, on) {
        c.fillStyle = on ? '#1c2a44' : '#141922'; rrect(c, x, y, w, h, 18); c.fill();
        c.strokeStyle = on ? '#2f8bff' : '#252c38'; c.lineWidth = 3; c.stroke();
        c.fillStyle = '#e1062c'; rrect(c, x + 28, y + 30, 70, 70, 16); c.fill();
        c.fillStyle = '#fff'; c.font = '700 30px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText((title || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase(), x + 63, y + 66);
        c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.font = '600 34px system-ui'; c.fillText(fitText(c, title, w - 60), x + 28, y + h - 58);
        c.fillStyle = '#8c94a3'; c.font = '400 24px system-ui'; c.fillText(fitText(c, sub, w - 60), x + 28, y + h - 24);
    }
    function drawHome(c, W, H, id8) {
        const top = id8 ? 120 : 110, left = id8 ? 80 : 150;
        c.fillStyle = '#e7e9ee'; c.font = '600 ' + (id8 ? 48 : 40) + 'px system-ui'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
        if (!id8) { c.fillText('Apps', left, 70); c.fillStyle = '#8c94a3'; c.font = '400 30px system-ui'; c.textAlign = 'right'; c.fillText(new Date().toTimeString().slice(0, 5) + '   ' + V.state.outside + ' °C', W - 40, 66); }
        else c.fillText('Apps', left, top + 40);
        const list = appTiles(), tw = id8 ? 420 : 380, th = 250, gap = 28, y0 = id8 ? top + 80 : top;
        homeTiles = [];
        const cols = Math.max(1, Math.floor((W - left - 40) / (tw + gap)));
        list.slice(0, cols * 2).forEach((a, i) => {
            const x = left + (i % cols) * (tw + gap), y = y0 + Math.floor(i / cols) * (th + gap);
            const running = st.state.app && st.state.app.key === a.key && st.state.running;
            tile(c, x, y, tw, th, a.title, running ? 'running - tap to open' : (a.key.startsWith('repo:') ? 'this repository' : 'imported') + '  ' + (a.version || ''), running);
            homeTiles.push({ x, y, w: tw, h: th, key: a.key, running });
        });
        if (!list.length) { c.fillStyle = '#8c94a3'; c.font = '400 32px system-ui'; c.fillText('No apps for ' + st.state.car + ' yet: import one in the Apps panel.', left, y0 + 60); }
        if (!id8) drawId7Column(c, H);
    }
    function drawId7Column(c, H) {
        // the HMI's back arrow and home under the app's see-through left column (x < 84)
        c.fillStyle = '#000'; c.fillRect(0, 0, 84, H);
        c.strokeStyle = '#cfd5df'; c.lineWidth = 5; c.lineCap = 'round'; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(52, 130); c.lineTo(30, 152); c.lineTo(52, 174); c.stroke();
        c.beginPath(); c.moveTo(24, 470); c.lineTo(42, 452); c.lineTo(60, 470); c.moveTo(29, 466); c.lineTo(29, 492); c.lineTo(55, 492); c.lineTo(55, 466); c.stroke();
    }
    function drawId8Chrome(c, W, H) {
        const v = V.state;
        c.fillStyle = '#000'; c.fillRect(0, 0, W, 76); c.fillRect(0, 840, W, H - 840);
        c.fillStyle = '#d6dae2'; c.font = '500 34px system-ui'; c.textBaseline = 'middle';
        c.textAlign = 'left'; c.fillText(new Date().toTimeString().slice(0, 5), 60, 40);
        c.textAlign = 'right'; c.fillText(v.outside + ' °C   ▮▮▮  ⦿', W - 60, 40);
        // climate bar: temperatures, fan, home
        c.font = '500 46px system-ui'; c.textAlign = 'left'; c.fillText('21.5°', 120, 900); c.textAlign = 'right'; c.fillText('21.5°', W - 120, 900);
        c.textAlign = 'center'; c.font = '500 30px system-ui'; c.fillStyle = '#8c94a3'; c.fillText('A/C   ✱ AUTO   ≋', W / 2 + 420, 900);
        c.strokeStyle = '#e7e9ee'; c.lineWidth = 5; c.lineJoin = 'round';
        c.beginPath(); c.moveTo(W / 2 - 34, 905); c.lineTo(W / 2, 872); c.lineTo(W / 2 + 34, 905); c.moveTo(W / 2 - 26, 898); c.lineTo(W / 2 - 26, 930); c.lineTo(W / 2 + 26, 930); c.lineTo(W / 2 + 26, 898); c.stroke();
    }
    function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
    function fitText(c, s, w) { s = String(s || ''); if (c.measureText(s).width <= w) return s; while (s.length > 1 && c.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }

    // touch: pointer -> screen px; the HMI's own parts handled here, the rest to the app
    const toScreen = (e) => { const r = cid.getBoundingClientRect(); return { x: (e.clientX - r.left) * cid.width / r.width, y: (e.clientY - r.top) * cid.height / r.height }; };
    let down = null, lastMove = 0;
    cid.addEventListener('pointerdown', (e) => {
        const p = toScreen(e), s = st.state; if (!s) return;
        const id8 = s.profile.hmi === 'ID8', shown = s.running && st.frame && s.screens && s.screens.length;
        if (id8 && p.y >= 840) { if (Math.abs(p.x - cid.width / 2) < 120) hmi('home'); return; }
        if (id8 && p.y < 76) return;
        if (!shown) {
            const t = homeTiles.find((q) => p.x >= q.x && p.x < q.x + q.w && p.y >= q.y && p.y < q.y + q.h);
            if (t) { if (t.running) hmi('open'); else launch(t.key); }
            return;
        }
        if (!id8 && p.x < 84) { hmi(p.y < 360 ? 'back' : 'home'); return; }
        cid.setPointerCapture(e.pointerId);
        down = p; post('/api/input', { type: 'touch', phase: 1, x: p.x, y: p.y });
    });
    cid.addEventListener('pointermove', (e) => {
        if (!down) return; const now = performance.now(); if (now - lastMove < 30) return; lastMove = now;
        const p = toScreen(e); post('/api/input', { type: 'touch', phase: 2, x: p.x, y: p.y });
    });
    const up = (e) => { if (!down) return; const p = toScreen(e); down = null; post('/api/input', { type: 'touch', phase: 3, x: p.x, y: p.y }); };
    cid.addEventListener('pointerup', up); cid.addEventListener('pointercancel', up);

    /* ---------------- controller ---------------- */
    const ccu = (action) => post('/api/input', { type: 'ccu', action }).catch(() => {});
    const hmi = (a) => post('/api/input', { type: 'hmi', a }).catch(() => {});
    $$('[data-ccu]').forEach((b) => b.addEventListener('click', () => ccu(b.dataset.ccu)));
    $$('[data-hmi]').forEach((b) => b.addEventListener('click', () => hmi(b.dataset.hmi)));
    const dial = $('#dial'); let rot = 0, drag = null, moved = false;
    dial.addEventListener('wheel', (e) => { e.preventDefault(); turn(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    dial.addEventListener('pointerdown', (e) => { dial.setPointerCapture(e.pointerId); drag = angle(e); moved = false; });
    dial.addEventListener('pointermove', (e) => {
        if (drag === null) return; const a = angle(e); let d = a - drag; if (d > 180) d -= 360; if (d < -180) d += 360;
        if (Math.abs(d) >= 22) { turn(d > 0 ? 1 : -1); drag = a; moved = true; }
    });
    dial.addEventListener('pointerup', () => { if (drag !== null && !moved) ccu('press'); drag = null; });
    function angle(e) { const r = dial.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180 / Math.PI; }
    function turn(d) { rot += d * 15; dial.querySelector('.grip').style.transform = 'rotate(' + rot + 'deg)'; ccu(d > 0 ? 'right' : 'left'); }
    document.addEventListener('keydown', (e) => {
        if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
        const k = e.key;
        if (k === 'Enter' || k === ' ') { ccu('press'); e.preventDefault(); }
        else if (k === ',' || k === '[') turn(-1); else if (k === '.' || k === ']') turn(1);
        else if (k === 'ArrowUp') ccu('n'); else if (k === 'ArrowDown') ccu('s');
        else if (k === 'ArrowLeft') ccu(e.shiftKey ? 'w' : 'left'); else if (k === 'ArrowRight') ccu(e.shiftKey ? 'e' : 'right');
        else if (k === 'Backspace' || k === 'Escape') { hmi('back'); e.preventDefault(); }
        else if (k === 'h' || k === 'H') hmi('home');
        else return;
    });

    /* ---------------- apps ---------------- */
    async function loadApps() {
        const r = await fetch('/api/apps').then((x) => x.json());
        st.apps = r.apps; st.catalogs = r.catalogs;
        $('#catSel').innerHTML = r.catalogs.map((c, i) => '<option value="' + i + '">' + esc(c.name) + '</option>').join('');
        renderApps();
    }
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function appItem(a) {
        const running = st.state && st.state.app && st.state.app.key === a.key && st.state.running;
        return '<div class="item' + (running ? ' running' : '') + '"><div class="meta"><div class="t">' + esc(a.title) + '<span class="badge ' + (a.hmi || '').toLowerCase() + '">' + esc(a.hmi || '?') + '</span></div>' +
            '<div class="s">' + esc(a.id) + ' ' + esc(a.version || '') + ' · ' + esc(a.source || '') + '</div></div>' +
            '<button data-launch="' + esc(a.key) + '">' + (running ? 'Restart' : a.key.startsWith('repo:') ? 'Build & run' : 'Run') + '</button>' +
            (a.key.startsWith('pkg:') ? '<button data-remove="' + esc(a.key) + '" title="Remove">✕</button>' : '') + '</div>';
    }
    function renderApps() {
        if (!st.apps) return;
        const repo = st.apps.filter((a) => a.key.startsWith('repo:')), pkg = st.apps.filter((a) => a.key.startsWith('pkg:'));
        $('#repoApps').innerHTML = repo.map(appItem).join('') || '<p class="muted">None.</p>';
        $('#pkgApps').innerHTML = pkg.map(appItem).join('') || '<p class="muted">None yet.</p>';
    }
    async function launch(key) {
        const a = st.apps.find((x) => x.key === key);
        if (a && a.hmi && st.state && a.hmi !== st.state.car) await post('/api/car', { car: a.hmi }).catch(() => {});
        toast((key.startsWith('repo:') ? 'Building and starting ' : 'Starting ') + (a ? a.title : key) + '…');
        try { await post('/api/launch', { key }); } catch (e) { toast(e.message, true); }
    }
    document.addEventListener('click', async (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.launch) launch(b.dataset.launch);
        else if (b.dataset.remove) { await post('/api/remove', { key: b.dataset.remove }); loadApps(); }
        else if (b.dataset.car) { try { await post('/api/car', { car: b.dataset.car }); } catch (err) { toast(err.message, true); } }
        else if (b.dataset.install) {
            const it = JSON.parse(b.dataset.install); b.disabled = true; b.textContent = 'Downloading…';
            try { const r = await post('/api/install', it); toast('Imported ' + r.app.title + ' ' + r.app.version); await loadApps(); launch(r.app.key); }
            catch (err) { toast(err.message, true); } finally { b.disabled = false; b.textContent = 'Install & run'; }
        } else if (b.dataset.click) post('/api/input', { type: 'click', id: b.dataset.click });
    });
    async function importFile(f) {
        toast('Importing ' + f.name + '…');
        const r = await fetch('/api/import?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
        const j = await r.json();
        if (!r.ok) return toast(j.error, true);
        toast('Imported ' + j.app.title + ' ' + j.app.version); await loadApps(); launch(j.app.key);
    }
    $('#file').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) importFile(f); });
    $('#catLoad').addEventListener('click', async () => {
        const c = st.catalogs[$('#catSel').value]; if (!c) return;
        $('#catItems').innerHTML = '<p class="muted">Loading ' + esc(c.url) + '…</p>';
        try {
            const r = await post('/api/catalog', { url: c.url });
            $('#catItems').innerHTML = r.items.map((it) => {
                const app = it.kind === 'app';
                return '<div class="item"><div class="meta"><div class="t">' + esc(it.title) + (it.hmi ? '<span class="badge ' + esc(String(it.hmi[0]).toLowerCase()) + '">' + esc(it.hmi.join('/')) + '</span>' : '') + '</div><div class="s" title="' + esc(it.description) + '">' + esc(it.id) + ' ' + esc(it.version) + ' · ' + esc(it.kind) + '</div></div>' +
                    (app && it.url ? '<button data-install=\'' + esc(JSON.stringify({ url: it.url, sha256: it.sha256, catalog: c.name })) + '\'>Install & run</button>' : '<span class="muted small">car only</span>') + '</div>';
            }).join('') || '<p class="muted">Empty catalog.</p>';
        } catch (e) { $('#catItems').innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; }
    });
    $('#catAdd').addEventListener('click', async () => {
        const url = $('#catUrl').value.trim(); if (!/^https?:\/\//.test(url)) return toast('A catalog.json URL, please', true);
        const list = st.catalogs.concat([{ name: url.replace(/^https?:\/\/(github\.com\/)?/, '').slice(0, 60), url }]);
        await post('/api/catalogs', { list }); $('#catUrl').value = ''; await loadApps(); $('#catSel').value = String(list.length - 1);
    });

    /* ---------------- the app panel ---------------- */
    function renderSettings() {
        const s = st.state, box = $('#appSettings');
        if (!s || !s.spec) { box.innerHTML = ''; $('#appInfo').textContent = s && s.app ? (s.running ? 'Starting ' + s.app.title + '…' : s.app.title + ' is not running.') : 'Start an app to see its settings, screens and renderer.'; return; }
        $('#appInfo').innerHTML = '<b>' + esc(s.spec.title) + '</b> ' + esc(s.spec.version) + ' <span class="muted">(' + esc(s.spec.id) + ')</span><br><span class="muted small">Screens: ' + esc((s.screens || []).join(' › ') || 'none shown') + '</span>';
        const vals = s.settings || {};
        box.innerHTML = '<h3>Settings</h3>' + (s.spec.settings || []).filter((x) => x.label && !/^_/.test(x.key)).map((x) => {
            const v = vals[x.key];
            if (x.type === 'bool') return '<label class="check"><input type="checkbox" data-set="' + esc(x.key) + '"' + (v ? ' checked' : '') + '> ' + esc(x.label) + '</label>';
            if (x.type === 'choice') return '<div class="row"><span class="small muted" style="flex:1">' + esc(x.label) + '</span><select data-set="' + esc(x.key) + '">' + (x.options || []).map((o) => '<option value="' + esc(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></div>';
            if (x.type === 'number') return '<div class="row"><span class="small muted" style="flex:1">' + esc(x.label) + '</span><select data-set="' + esc(x.key) + '" data-num="1">' + (x.steps || [v]).map((o) => '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></div>';
            return '<div class="row small"><span class="muted" style="flex:1">' + esc(x.label) + '</span><code>' + esc(JSON.stringify(v)) + '</code></div>';
        }).join('');
    }
    $('#appSettings').addEventListener('change', (e) => {
        const el = e.target, k = el.dataset.set; if (!k) return;
        const v = el.type === 'checkbox' ? el.checked : el.dataset.num ? Number(el.value) : el.value;
        post('/api/input', { type: 'set', k, v });
    });
    function renderButtons() {
        const s = st.state, box = $('#appButtons'); if (!s || !s.spec) { box.innerHTML = ''; return; }
        const sc = (s.spec.screens || []).find((x) => x.name === (s.screens || [])[s.screens.length - 1]);
        const btns = sc ? (sc.buttons || []).map((b) => b) : [];
        box.innerHTML = btns.map((b) => '<button data-click="' + esc(b[0]) + '" class="' + (s.focus === b[0] ? 'on' : '') + '">' + esc(b[1] || b[0]) + '</button>').join('') || '<span class="muted small">None.</span>';
    }
    function renderRenderer() {
        const r = st.state && st.state.renderer;
        $('#rendererInfo').textContent = r ? [
            'connected  ' + r.connected + (r.native ? '  (mgu-render/1)' : '  (IterioDev / upstream dialect)'),
            'hello      ' + r.hello, 'shown      ' + r.visible + '   controller grab ' + r.grab, 'frames     ' + r.frames,
            'placement  ' + (r.place ? [r.place.x, r.place.y, r.place.w, r.place.h].join(', ') + '  scale ' + (+r.place.scale).toFixed(3) + '  offset ' + Math.round(r.place.ox) + ', ' + Math.round(r.place.oy) : '-'),
        ].join('\n') : '-';
    }
    $('#stopApp').addEventListener('click', () => post('/api/stop'));
    $('#restartApp').addEventListener('click', () => { if (st.state && st.state.app) launch(st.state.app.key); });

    /* ---------------- log ---------------- */
    const LV = { debug: 0, info: 1, warn: 2, error: 3 };
    const logs = [];
    function addLog(e) {
        logs.push(e); if (logs.length > 1500) logs.shift();
        if (LV[e.l] >= LV[$('#logLevel').value]) appendLog(e);
    }
    function appendLog(e) {
        const box = $('#log'), atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
        const d = document.createElement('div'); d.className = e.l;
        d.innerHTML = '<span class="src">' + new Date(e.t).toTimeString().slice(0, 8) + ' ' + esc(e.src) + '</span> ' + esc(e.s);
        box.appendChild(d); while (box.childNodes.length > 800) box.removeChild(box.firstChild);
        if (atEnd) box.scrollTop = box.scrollHeight;
    }
    $('#logLevel').addEventListener('change', () => { $('#log').innerHTML = ''; logs.filter((e) => LV[e.l] >= LV[$('#logLevel').value]).forEach(appendLog); });
    $('#logClear').addEventListener('click', () => { logs.length = 0; $('#log').innerHTML = ''; });

    /* ---------------- vehicle panel ---------------- */
    const SL = [
        ['speed', 'Speed', 0, 300, 1, 'km/h'], ['rpm', 'Revs', 600, 7500, 50, 'rpm'], ['battery', '12 V battery', 5, 100, 1, '%'],
        ['coolant', 'Coolant', 20, 130, 1, '°C'], ['oil', 'Oil', 20, 150, 1, '°C'], ['gLat', 'Lateral g', -1.2, 1.2, 0.05, 'g'],
        ['outside', 'Outside', -10, 45, 1, '°C'], ['fuel', 'Fuel', 0, 100, 1, '%'],
    ];
    $('#sliders').innerHTML = SL.map((x) => '<div class="sl"><label>' + x[1] + '</label><input type="range" id="sl-' + x[0] + '" min="' + x[2] + '" max="' + x[3] + '" step="' + x[4] + '"><output id="o-' + x[0] + '"></output></div>').join('') +
        '<label class="check small"><input type="checkbox" id="rpmAuto" checked> Revs follow speed and gear</label>';
    SL.forEach((x) => {
        const el = $('#sl-' + x[0]);
        el.addEventListener('input', () => {
            const v = Number(el.value);
            if (x[0] === 'speed' && V.demoOn) setDemo(false);
            if (x[0] === 'rpm') { $('#rpmAuto').checked = false; V.set('rpmAuto', false); }
            if (x[0] === 'speed' && v > 0 && (V.state.gear === 'P' || V.state.gear === 'N')) setGear('D');
            V.set(x[0], v);
        });
    });
    $('#rpmAuto').addEventListener('change', (e) => V.set('rpmAuto', e.target.checked));
    const setDemo = (on) => { V.demo(on); $('#demo').classList.toggle('on', on); $('#demo').textContent = on ? '■ Stop demo' : '▶ Demo drive'; };
    $('#demo').addEventListener('click', () => setDemo(!V.demoOn));
    const setGear = (g) => { V.set('gear', g); $$('#gearSeg button').forEach((b) => b.classList.toggle('on', b.dataset.gear === g)); };
    $$('#gearSeg button').forEach((b) => b.addEventListener('click', () => { setDemo(false); setGear(b.dataset.gear); if (b.dataset.gear === 'P') V.set('speed', 0); }));
    $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => { V.set('mode', b.dataset.mode); $$('#modeSeg button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('#daySeg button').forEach((b) => b.addEventListener('click', () => { V.set('day', b.dataset.day === '1'); $$('#daySeg button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('[data-quick]').forEach((b) => b.addEventListener('click', () => {
        setDemo(false);
        const q = b.dataset.quick;
        if (q === 'park') { V.set('speed', 0); setGear('P'); } else { setGear('D'); V.set('speed', q === 'city' ? 50 : 110); }
    }));
    $$('#navSrc button').forEach((b) => b.addEventListener('click', () => { V.nav.src = b.dataset.src; $$('#navSrc button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#routeSel').innerHTML = Object.keys(V.ROUTES).map((k) => '<option value="' + k + '">' + V.ROUTES[k].name + '</option>').join('');
    $('#routeSel').addEventListener('change', (e) => V.setRoute(e.target.value));
    $('#routeReset').addEventListener('click', () => V.setRoute($('#routeSel').value));
    let lastUi = 0, lastPost = 0;
    V.onTick((s) => {
        const now = performance.now();
        if (now - lastUi > 150) {
            lastUi = now;
            SL.forEach((x) => { const el = $('#sl-' + x[0]); if (document.activeElement !== el) el.value = s[x[0]]; $('#o-' + x[0]).textContent = (x[4] < 1 ? (+s[x[0]]).toFixed(2) : Math.round(s[x[0]])) + ' ' + x[5]; });
            if (V.demoOn) $$('#gearSeg button').forEach((b) => b.classList.toggle('on', b.dataset.gear === s.gear));
        }
        if (now - lastPost > 100) {
            lastPost = now;
            const snap = V.snapshot();
            post('/api/input', { type: 'vehicle', v: { speed: s.speed, rpm: s.rpm, gear: s.gear === 'M' ? 'M' + s.mGear : s.gear === 'D' ? 'D' + s.mGear : s.gear, gLong: s.gLong, gLat: s.gLat, coolant: s.coolant, oil: s.oil, torque: s.torque, battery: s.battery } }).catch(() => {});
            // web prototypes get the car 10 a second
            $$('.web iframe').forEach((f) => { try { f.contentWindow.postMessage({ type: 'bcs-sim', car: st.state && st.state.car, kombi: st.kmode, hud: st.hmode, vehicle: snap }, '*'); } catch (e) {} });
        }
    });

    /* ---------------- displays panel ---------------- */
    $$('#kMode button').forEach((b) => b.addEventListener('click', () => { st.kmode = b.dataset.k; $$('#kMode button').forEach((x) => x.classList.toggle('on', x === b)); positionWeb(); }));
    $$('#hMode button').forEach((b) => b.addEventListener('click', () => { st.hmode = b.dataset.h; $$('#hMode button').forEach((x) => x.classList.toggle('on', x === b)); positionWeb(); }));
    $('#webGo').addEventListener('click', () => {
        const url = $('#webUrl').value.trim(); if (!url) return;
        const t = $('#webTarget').value;
        st.web[t] = url;
        if (t === 'kombi' || t === 'kombifull') { st.kmode = t === 'kombi' ? 'web' : 'web-full'; $$('#kMode button').forEach((x) => x.classList.toggle('on', x.dataset.k === 'web')); }
        if (t === 'hud') { st.hmode = 'web'; $$('#hMode button').forEach((x) => x.classList.toggle('on', x.dataset.h === 'web')); }
        positionWeb();
    });
    $('#webClear').addEventListener('click', () => { const t = $('#webTarget').value; delete st.web[t]; positionWeb(); });
    function frameFor(box, key, rect, W, H) {
        let f = box.querySelector('iframe[data-k="' + key + '"]');
        if (!rect || !st.web[key]) { if (f) f.remove(); return; }
        if (!f) { f = document.createElement('iframe'); f.dataset.k = key; f.setAttribute('allow', 'autoplay; fullscreen'); box.appendChild(f); }
        if (f.dataset.src !== st.web[key]) { f.src = st.web[key]; f.dataset.src = st.web[key]; }
        Object.assign(f.style, { left: rect.x / W * 100 + '%', top: rect.y / H * 100 + '%', width: rect.w / W * 100 + '%', height: rect.h / H * 100 + '%' });
    }
    function positionWeb() {
        if (!st.state) return;
        const style = st.state.profile.kombi.style;
        frameFor($('#webKombi'), 'kombi', st.kmode === 'web' ? K.centre(style, 'web') : null, 1920, 720);
        frameFor($('#webKombi'), 'kombifull', st.kmode === 'web-full' ? K.centre(style, 'fullmap') : null, 1920, 720);
        frameFor($('#webHud'), 'hud', st.hmode === 'web' ? { x: 0, y: 0, w: 1200, h: 400 } : null, 1200, 400);
        const p = st.state.profile.cid;
        frameFor($('#webCid'), 'cid', st.web.cid ? p.area : null, p.screen.w, p.screen.h);
    }

    /* ---------------- snapshots, view ---------------- */
    const shot = (cv, name) => { const a = document.createElement('a'); a.download = name + '-' + (st.state ? st.state.car : '') + '-' + Date.now() + '.png'; a.href = cv.toDataURL('image/png'); a.click(); };
    $('#shotCid').addEventListener('click', () => shot(cid, 'cid'));
    $('#shotKombi').addEventListener('click', () => shot(kombi, 'kombi'));
    $('#shotHud').addEventListener('click', () => shot(hud, 'hud'));
    $$('#viewSeg button').forEach((b) => b.addEventListener('click', () => {
        st.view = b.dataset.view; $$('#viewSeg button').forEach((x) => x.classList.toggle('on', x === b));
        $('#stage').className = 'stage view-' + st.view;
    }));
    $$('#tabs button').forEach((b) => b.addEventListener('click', () => {
        $$('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
        $$('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
    }));

    /* ---------------- drawing loop ---------------- */
    function frame() {
        if (st.state) {
            drawCid();
            const v = V.state, nav = V.nav, o = { kmode: st.kmode, hmode: st.hmode, mirror: st.frame ? st.img : null };
            if (st.view !== 'cid' && st.view !== 'hud') (st.state.profile.kombi.style === 'id8' ? K.drawId8 : K.drawId7)(kctx, v, nav, o);
            if (st.view === 'cockpit' || st.view === 'hud') K.drawHud(hctx, v, nav, o);
        }
        requestAnimationFrame(frame);
    }
    connect(); loadApps(); requestAnimationFrame(frame);
})();
