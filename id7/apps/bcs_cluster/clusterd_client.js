// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* The app's side of bcs-cluster-d's socket (native/bcs-cluster-d/clusterd.js): newline-delimited JSON, reconnecting.
 * On every connect it sends hello and the settings again (the service keeps them too). 'status' with the service's
 * status object; 'up' / 'down'. */
const net = require('net');
const EventEmitter = require('events');

const SOCK = '/run/bcs-cluster-d/ctl.sock';

class Clusterd extends EventEmitter {
    constructor(o) {
        super();
        this.o = o || {};
        this.path = this.o.socket || SOCK;
        this.sock = null;
        this.up = false;
        this.status = null;
        this.onConnect = null;   // () => [messages] sent first on every connect
    }

    connect() { this.closed = false; this._open(); }

    close() { this.closed = true; clearTimeout(this.timer); if (this.sock) this.sock.destroy(); this.sock = null; }

    send(o) {
        if (!this.sock || !this.up) return false;
        try { this.sock.write(JSON.stringify(o) + '\n'); return true; } catch (e) { return false; }
    }

    _open() {
        if (this.closed || this.sock) return;
        const s = net.connect(this.path);
        this.sock = s;
        s.setEncoding('utf8');
        let buf = '';
        s.on('connect', () => {
            this.up = true;
            (this.onConnect ? this.onConnect() : []).forEach((m) => this.send(m));
            this.emit('up');
        });
        s.on('data', (d) => {
            buf += d;
            if (buf.length > 1 << 20) { s.destroy(); return; }
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i);
                buf = buf.slice(i + 1);
                let m = null;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m && m.ev === 'status') { this.status = m; this.emit('status', m); }
            }
        });
        s.on('error', () => {});
        s.on('close', () => {
            if (this.sock !== s) return;
            this.sock = null;
            const was = this.up;
            this.up = false;
            this.status = null;
            if (was) this.emit('down');
            if (!this.closed) this.timer = setTimeout(() => this._open(), 1000);
        });
    }
}

module.exports = { Clusterd, SOCK };
