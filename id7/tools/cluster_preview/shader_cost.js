// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
'use strict';
/* What a fragment shader asks of the car's cluster, from its text: looks at pictures and operations, as a driver sees it once every function is written out where it is called and every loop unrolled.
 * (the KOMBI's renderer restarts when one pass takes 1.2 s, and a shader is compiled inside one: 1.24.0 put one of about 60 looks there, and the cluster went dark) */
const block = (s, at) => { let d = 0; for (let i = at; i < s.length; i++) { if (s[i] === '{') d++; else if (s[i] === '}' && --d === 0) return i; } return s.length; };
function cost(fs) {
    const s = fs.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/#[^\n]*/g, ''), F = {}, done = {}, re = /\b(?:void|float|int|bool|vec[234]|mat[234])\s+(\w+)\s*\([^()]*\)\s*\{/g; let m;
    while ((m = re.exec(s))) { const a = s.indexOf('{', m.index), b = block(s, a); (F[m[1]] = F[m[1]] || []).push(s.slice(a + 1, b)); re.lastIndex = b; }
    const of = (t) => {
        let looks = 0, ops = 0, r = /\bfor\s*\([^;]*;[^;]*?<=?\s*(\d+)[^;]*;[^)]*\)\s*/g, q;
        while ((q = r.exec(t))) { const a = q.index + q[0].length, e = t[a] === '{' ? block(t, a) + 1 : t.indexOf(';', a) + 1, c = of(t.slice(a, e)); looks += c.looks * q[1]; ops += c.ops * q[1]; t = t.slice(0, q.index) + ';' + t.slice(e); r.lastIndex = q.index; }
        looks += (t.match(/\btexture(2D|2DLod)?\s*\(/g) || []).length; ops += (t.match(/[-+*\/<>?]|\b(mix|step|smoothstep|clamp|min|max|abs|floor|fract|mod|length|dot|sin|cos|pow|exp|sqrt)\b/g) || []).length;
        (t.match(/\b\w+(?=\s*\()/g) || []).forEach((n) => { if (F[n]) { const c = fn(n); looks += c.looks; ops += c.ops; } });
        return { looks: looks, ops: ops };
    };
    const fn = (n) => done[n] || (done[n] = F[n].map(of).reduce((a, b) => ({ looks: Math.max(a.looks, b.looks), ops: Math.max(a.ops, b.ops) })));
    return F.main ? fn('main') : { looks: 0, ops: 0 };
}
module.exports = { cost: cost };
