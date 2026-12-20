/*
 * BCS NAV 1.8.8: the tyre page's car from above, a sports saloon with a long bonnet, two kidney slots, angled lights and
 * a cabin set to the rear, its four tyres in the colour of their pressure. BCS's own drawing; drawn again only when a
 * tyre's colour changes.
 */
'use strict';

const K = 2, HALF = 23, LEN = 100;   // px a unit; half its width and its length, units
const W = HALF * 2 * K, H = LEN * K;
const TYRE = [[112, 116, 128], [46, 214, 112], [255, 150, 24], [255, 48, 52]];   // not known, fine, low, very low
const WHEELS = [22, 80];             // the axles, units from the nose

/* a closed line through the points (Catmull-Rom), n pieces between two */
function curve(p, n) {
    const out = [], at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
    for (let i = 0; i < p.length - 1; i++)
        for (let j = 0; j < n; j++) {
            const t = j / n, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
            out.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
        }
    out.push(p[p.length - 1]);
    return out;
}
/* a half from the middle line out and back to it: the whole, both sides */
const whole = (half) => half.concat(half.slice().reverse().map((q) => [-q[0], q[1]]));
const flip = (p) => p.map((q) => [-q[0], q[1]]);
const stroke = (a, b, r) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[1] - a[1]) / l * r, y = -(b[0] - a[0]) / l * r; return [[a[0] + x, a[1] + y], [b[0] + x, b[1] + y], [b[0] - x, b[1] - y], [a[0] - x, a[1] - y]]; };

/* one shape over px: c a colour or f(x, y) in units; four lines a row, exact across */
function fill(px, pts, c, alpha) {
    const p = pts.map((q) => [(q[0] + HALF) * K, q[1] * K]), cov = new Float32Array(W);
    const y0 = Math.max(0, Math.floor(Math.min.apply(null, p.map((q) => q[1])))), y1 = Math.min(H, Math.ceil(Math.max.apply(null, p.map((q) => q[1]))));
    for (let y = y0; y < y1; y++) {
        cov.fill(0);
        for (let s = 0; s < 4; s++) {
            const Y = y + (s + 0.5) / 4, xs = [];
            for (let i = 0, j = p.length - 1; i < p.length; j = i++)
                if ((p[i][1] > Y) !== (p[j][1] > Y)) xs.push(p[i][0] + (Y - p[i][1]) * (p[j][0] - p[i][0]) / (p[j][1] - p[i][1]));
            xs.sort((a, b) => a - b);
            for (let i = 0; i + 1 < xs.length; i += 2)
                for (let x = Math.max(0, Math.floor(xs[i])); x < Math.min(W, xs[i + 1]); x++)
                    cov[x] += Math.max(0, Math.min(x + 1, xs[i + 1]) - Math.max(x, xs[i])) / 4;
        }
        for (let x = 0; x < W; x++) {
            const a = cov[x] * (alpha === undefined ? 1 : alpha), i = (y * W + x) * 4;
            if (a <= 0.002) continue;
            const col = typeof c === 'function' ? c((x + 0.5) / K - HALF, (y + 0.5) / K) : c, b = px[i + 3] / 255, o = a + b * (1 - a);
            for (let k = 0; k < 3; k++) px[i + k] = Math.round((col[k] * a + px[i + k] * b * (1 - a)) / o);
            px[i + 3] = Math.round(255 * o);
        }
    }
}

const BODY = [[0, 1.6], [5, 1.7], [10.5, 3], [14.6, 6.4], [16.8, 12], [17.7, 21], [17.3, 32], [16.9, 44], [17.3, 60], [18.1, 74], [18, 84], [16.6, 92], [13.6, 96.6], [7, 98.3], [0, 98.6]];
const GLASS = [20, 23, 30], LINE = [84, 90, 104];

/* levels: front left, front right, rear left, rear right: 0 not known, 1 fine, 2 low, 3 very low */
function carPixels(levels) {
    const px = Buffer.alloc(W * H * 4), both = (p, c, a) => { fill(px, p, c, a); fill(px, flip(p), c, a); };
    const tyre = (x, y, r) => { const o = []; [[1, -1], [1, 1], [-1, 1], [-1, -1]].forEach((q, i) => { for (let j = 0; j < 5; j++) { const t = (i - 1 + j / 4) * Math.PI / 2; o.push([x + q[0] * (r[0] - 1.6) + 1.6 * Math.cos(t), y + q[1] * (r[1] - 1.6) + 1.6 * Math.sin(t)]); } }); return o; };
    (levels || []).forEach((l, i) => fill(px, tyre((i % 2 ? 1 : -1) * 19, WHEELS[i >> 1], [3.8, 9.2]), TYRE[l] || TYRE[0]));
    both([[16, 40.4], [20.6, 41.2], [21.6, 43], [21, 44.8], [16, 44.2]], [196, 200, 210]);                       // the mirrors
    const body = whole(curve(BODY, 8));
    fill(px, body, [240, 242, 247]);                                                                          // its edge
    fill(px, body.map((q) => [q[0] * 0.945, 50 + (q[1] - 50) * 0.981]), (x, y) => { const s = 1 - 0.42 * Math.pow(Math.abs(x) / 17, 2.4) - 0.1 * Math.abs(y - 45) / 50; return [178 * s, 183 * s, 195 * s]; });
    both(stroke([4.4, 9], [7.6, 33], 0.42), LINE); both(stroke([12.2, 11], [13.4, 35], 0.36), LINE, 0.8);      // the bonnet's creases
    both(curve([[0.7, 3.2], [3.6, 2.9], [5.3, 4.2], [4.7, 6.8], [2.6, 7.6], [0.9, 7], [0.7, 3.2]], 5), GLASS);   // the kidneys
    both([[8.2, 5], [12.4, 6], [15.4, 10.6], [15.2, 12.2], [11.6, 9.2], [8.2, 7.6]], [250, 252, 255]);        // the lights
    fill(px, whole(curve([[0, 33], [6, 33.4], [11.4, 35.4], [13.9, 38.4], [12.8, 43], [11.4, 47.4], [6, 46.2], [0, 45.8]], 5)), GLASS);   // the windscreen
    both([[14.9, 41.2], [15.5, 50], [15.6, 62], [14.9, 73.6], [12.5, 68], [12.3, 58], [12.3, 50]], GLASS);    // the side windows
    both(stroke([12.3, 59.5], [15.6, 59.5], 0.5), [176, 180, 190]);
    fill(px, whole([[0, 70.6], [8, 70.6], [11.6, 70], [13.6, 78.4], [9, 81.2], [0, 82]]), GLASS);            // the rear window
    both(stroke([0, 88.6], [9, 87.8], 0.36), LINE); both(stroke([9, 87.8], [14.6, 85], 0.36), LINE);           // the boot
    both([[7.4, 94.4], [13, 93.4], [16, 89.4], [16.6, 90.6], [14.2, 95.2], [7.4, 96.6]], [226, 30, 44]);    // the rear lights
    return px;
}

module.exports = { carPixels, W, H, WHEELS, K, TYRE };
