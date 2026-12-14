'use strict';
/* BCS MGU Simulator - the car: speed, gears, engine, drive mode, a demo drive and a navigation route. The Kombi,
 * the HUD and web prototypes draw from it; sim.js feeds it to the app as SOME/IP signals. */
(function () {
    const ROUTES = {
        klcc: { name: 'Kuala Lumpur - to KLCC', steps: [
            { m: 'straight', st: 'Jalan Tun Razak', d: 900, lim: 60 }, { m: 'right', st: 'Jalan Ampang', d: 650, lim: 50 },
            { m: 'left', st: 'Jalan P. Ramlee', d: 420, lim: 50 }, { m: 'roundabout', exit: 2, st: 'Persiaran KLCC', d: 300, lim: 40 },
            { m: 'right', st: 'Jalan Pinang', d: 260, lim: 40 }, { m: 'arrive', st: 'Suria KLCC', d: 120, lim: 30 }] },
        sepang: { name: 'Expressway - to Sepang Circuit', steps: [
            { m: 'exit-left', st: 'ELITE - exit 603', d: 4200, lim: 110 }, { m: 'straight', st: 'Lebuhraya KLIA', d: 3600, lim: 90 },
            { m: 'roundabout', exit: 3, st: 'Jalan Pekeliling 4', d: 1500, lim: 70 }, { m: 'left', st: 'Persiaran Sepang', d: 900, lim: 60 },
            { m: 'arrive', st: 'Sepang International Circuit', d: 400, lim: 40 }] },
        sg: { name: 'Singapore - to Marina Bay', steps: [
            { m: 'straight', st: 'ECP', d: 2800, lim: 90 }, { m: 'exit-right', st: 'Sheares Ave', d: 1200, lim: 70 },
            { m: 'left', st: 'Bayfront Ave', d: 600, lim: 50 }, { m: 'uturn', st: 'Bayfront Ave', d: 300, lim: 40 },
            { m: 'arrive', st: 'Marina Bay Sands', d: 150, lim: 30 }] },
    };
    const s = {
        speed: 0, rpm: 750, rpmAuto: true, gear: 'P', mGear: 1, mode: 'comfort', battery: 85, coolant: 90, oil: 95,
        gLong: 0, gLat: 0, torque: 0, outside: 31, fuel: 68, limit: 60, day: true, odo: 24318, trip: 0, heading: 0,
        media: { title: 'BCS TUBE - demo video', artist: 'BCS Automotive', pct: 0 },
    };
    const nav = { src: 'bmw', route: 'klcc', i: 0, left: ROUTES.klcc.steps[0].d, done: false };
    let demo = false, demoT = 0, last = performance.now(), prevSpeed = 0;
    const listeners = [];

    const autoRpm = () => {
        if (s.gear === 'P' || s.gear === 'N') return 750 + (demo ? 0 : 0);
        const v = Math.abs(s.speed);
        const shift = s.mode === 'sport' || s.mode === 'sportplus' ? 42 : s.mode === 'eco' ? 26 : 32;    // km/h per gear
        const g = s.gear === 'M' ? s.mGear : Math.max(1, Math.min(8, Math.ceil(v / shift)));
        if (s.gear !== 'M') s.mGear = g;
        const ratio = [0, 3.9, 2.4, 1.6, 1.2, 1.0, 0.82, 0.68, 0.58][g];
        return Math.max(750, Math.min(7200, v * ratio * 19 + 700 + (s.mode === 'sport' || s.mode === 'sportplus' ? 600 : 0)));
    };
    function step(dt) {
        if (demo) runDemo(dt);
        if (s.rpmAuto) s.rpm = autoRpm();
        const acc = (s.speed - prevSpeed) / 3.6 / Math.max(dt, 0.001);       // m/s²
        s.gLong += ((acc / 9.81) - s.gLong) * Math.min(1, dt * 4);
        prevSpeed = s.speed;
        s.torque = Math.max(0, Math.min(650, (s.rpm - 700) / 6500 * 420 + Math.max(0, s.gLong) * 380));
        const km = Math.abs(s.speed) * dt / 3600;
        s.odo += km; s.trip += km; s.fuel = Math.max(3, s.fuel - km * 0.012);
        s.heading = (s.heading + s.gLat * dt * 40 + 360) % 360;
        s.media.pct = (s.media.pct + dt / 240) % 1;
        // the route: the current step's distance runs down with the speed
        if (nav.src !== 'off' && !nav.done) {
            nav.left -= Math.abs(s.speed) / 3.6 * dt * (demo ? 4 : 1);
            const r = ROUTES[nav.route];
            if (nav.left <= 0) {
                if (nav.i < r.steps.length - 1) { nav.i++; nav.left = r.steps[nav.i].d; } else { nav.left = 0; nav.done = true; }
            }
            s.limit = r.steps[nav.i].lim;
        }
    }
    // the demo: off from the lights, cruise, a bend, brake to a stop, wait, again
    function runDemo(dt) {
        demoT += dt;
        const t = demoT % 64, limit = s.limit || 60;
        let target;
        if (t < 4) target = 0; else if (t < 14) target = Math.min(limit + 10, (t - 4) * 9); else if (t < 30) target = limit + 8;
        else if (t < 38) target = Math.min(140, limit + 50); else if (t < 48) target = limit; else if (t < 56) target = Math.max(0, limit - (t - 48) * 9); else target = 0;
        s.gear = target > 0 || s.speed > 0.5 ? (s.mode === 'sportplus' ? 'M' : 'D') : 'D';
        const k = target > s.speed ? (s.mode === 'sport' || s.mode === 'sportplus' ? 1.6 : 1) : 1.8;
        s.speed += Math.max(-dt * 22 * k, Math.min(dt * 12 * k, target - s.speed));
        if (s.speed < 0.3 && target === 0) s.speed = 0;
        s.gLat = t > 30 && t < 38 ? Math.sin((t - 30) / 8 * Math.PI) * 0.55 : t > 14 && t < 20 ? -Math.sin((t - 14) / 6 * Math.PI) * 0.3 : 0;
        if (s.mode === 'sportplus' && s.gear === 'M') s.mGear = Math.max(1, Math.min(8, Math.ceil(s.speed / 38)));
    }
    function loop(now) {
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        step(dt);
        listeners.forEach((fn) => fn(s, nav));
        requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    window.Vehicle = {
        state: s, nav, ROUTES,
        onTick: (fn) => listeners.push(fn),
        set(k, v) { s[k] = v; if (k === 'speed') prevSpeed = v; },
        demo(on) { demo = on; demoT = 0; if (!on) { s.gLat = 0; } },
        get demoOn() { return demo; },
        setRoute(id) { if (ROUTES[id]) { nav.route = id; nav.i = 0; nav.left = ROUTES[id].steps[0].d; nav.done = false; } },
        /** what's left: metres to the end and an ETA */
        remaining() {
            const r = ROUTES[nav.route]; let m = nav.left;
            for (let k = nav.i + 1; k < r.steps.length; k++) m += r.steps[k].d;
            const avg = Math.max(30, Math.abs(s.speed) || 40), sec = m / (avg / 3.6);
            const eta = new Date(Date.now() + sec * 1000);
            return { m, sec, eta: eta.toTimeString().slice(0, 5) };
        },
        step() { const r = ROUTES[nav.route]; return r.steps[nav.i]; },
        nextStep() { const r = ROUTES[nav.route]; return r.steps[nav.i + 1] || null; },
        /** for web prototypes and the app feed */
        snapshot() {
            const st = this.step(), rem = this.remaining();
            return {
                speed: Math.round(s.speed), rpm: Math.round(s.rpm), gear: s.gear === 'M' ? 'M' + s.mGear : s.gear === 'D' ? 'D' + s.mGear : s.gear,
                mode: s.mode, battery: s.battery, coolant: s.coolant, oil: s.oil, outside: s.outside, fuel: Math.round(s.fuel), range: Math.round(s.fuel * 7.2),
                gLong: +s.gLong.toFixed(3), gLat: +s.gLat.toFixed(3), torque: Math.round(s.torque), limit: s.limit, day: s.day, odo: Math.floor(s.odo),
                nav: nav.src === 'off' ? null : { source: nav.src, maneuver: st.m, exit: st.exit || null, street: st.st, distance: Math.max(0, Math.round(nav.left)), remaining: Math.round(rem.m), eta: rem.eta, arrived: nav.done },
            };
        },
    };
})();
