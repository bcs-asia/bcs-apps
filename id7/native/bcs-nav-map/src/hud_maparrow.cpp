// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 JustAnotherPU
#include "hud_maparrow.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <regex>
#include <vector>

namespace woc {

std::string turn_label(float deg, float slight_max)
{
    const float a = std::fabs(deg);
    const char *side = deg < 0 ? "left" : "right";
    if (a < 20) return "straight";
    if (a < slight_max) return std::string("slight_") + side;
    if (a < 120) return side;
    if (a < 165) return std::string("sharp_") + side;
    return "uturn_left";
}

namespace {

/* test/data/carplay-card-30m.pgm's street reads at 0.81 at worst; the same
 * names rendered semibold read 0.70 and up, a wrong letter (G as C) 0.62 */
const float kStreetMin = 0.7f;

/* A road shield before the street (a grey road number box, the car 2026-11-08) is
 * a run of columns mostly mid-grey; a letter's antialiased edge is a column
 * or two. A run of 20 or more starting in the first quarter is blanked to
 * the card's black up to the shield's last lit column. */
void blank_shield(Gray *g)
{
    const unsigned need = g->h / 4 + 1;
    unsigned run = 0, x = 0;
    for (; x < g->w; x++) {
        unsigned n = 0;
        for (unsigned y = 0; y < g->h; y++) {
            const uint8_t v = g->px[(size_t)y * g->w + x];
            n += v >= 60 && v <= 200;
        }
        if (n >= need) {
            run++;
        } else if (run >= 20) {
            break;
        } else {
            run = 0;
            if (x > g->w / 4) return;
        }
    }
    if (run < 20) return;
    for (;; x++) {   /* through the shield's border */
        bool lit = false;
        for (unsigned y = 0; x < g->w && y < g->h && !lit; y++)
            lit = g->px[(size_t)y * g->w + x] >= 60;
        if (!lit) break;
    }
    for (unsigned y = 0; y < g->h; y++)
        std::fill(g->px.begin() + (size_t)y * g->w, g->px.begin() + (size_t)y * g->w + std::min(x, g->w), 0);
}

/* Geodesic BFS inside the part (lab == id) from s; the farthest pixel, and
 * each pixel's parent when par is given. */
int bfs(const std::vector<int> &lab, int id, unsigned w, unsigned h, int s, std::vector<int> *dist,
        std::vector<int> *par)
{
    std::vector<int> q;
    q.push_back(s);
    (*dist)[s] = 0;
    if (par) (*par)[s] = -1;
    int far = s;
    for (size_t i = 0; i < q.size(); i++) {
        const int p = q[i], px = p % (int)w, py = p / (int)w;
        if ((*dist)[p] > (*dist)[far]) far = p;
        for (int dy = -1; dy <= 1; dy++)
            for (int dx = -1; dx <= 1; dx++) {
                const int x = px + dx, y = py + dy;
                if (x < 0 || y < 0 || x >= (int)w || y >= (int)h) continue;
                const int r = y * (int)w + x;
                if (lab[r] != id || (*dist)[r] >= 0) continue;
                (*dist)[r] = (*dist)[p] + 1;
                if (par) (*par)[r] = p;
                q.push_back(r);
            }
    }
    return far;
}

}  // namespace

Reading MapArrowReader::read(const uint8_t *y, unsigned w, unsigned h)
{
    angle_ = 0;
    Reading none;
    if (w < 16 || h < 16) return none;
    const size_t n = (size_t)w * h;
    const unsigned top = h * c_.skip_top_pct / 100;
    /* buffers kept between reads: no 7 MB of allocations every sample */
    std::vector<uint8_t> &m = m_, &e = e_;
    m.assign(n, 0);
    e.assign(n, 0);
    for (unsigned r = top; r < h; r++)
        for (unsigned x = 0; x < w; x++)
            m[(size_t)r * w + x] = y[(size_t)r * w + x] >= c_.min_luma;
    /* opening 3x3: erode into e, dilate back into m */
    for (unsigned r = 1; r + 1 < h; r++)
        for (unsigned x = 1; x + 1 < w; x++) {
            bool all = true;
            for (int dy = -1; dy <= 1 && all; dy++)
                for (int dx = -1; dx <= 1; dx++)
                    if (!m[(r + dy) * w + x + dx]) { all = false; break; }
            e[(size_t)r * w + x] = all;
        }
    for (size_t i = 0; i < n; i++) m[i] = 0;
    for (unsigned r = 1; r + 1 < h; r++)
        for (unsigned x = 1; x + 1 < w; x++)
            if (e[(size_t)r * w + x])
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++) m[(r + dy) * w + x + dx] = 1;
    /* integral image, for the 7x7 cores */
    std::vector<uint32_t> &ii = ii_;
    ii.assign((size_t)(w + 1) * (h + 1), 0);
    for (unsigned r = 0; r < h; r++)
        for (unsigned x = 0; x < w; x++)
            ii[(r + 1) * (w + 1) + x + 1] = m[(size_t)r * w + x] + ii[r * (w + 1) + x + 1] +
                                            ii[(r + 1) * (w + 1) + x] - ii[r * (w + 1) + x];
    auto core = [&](unsigned x, unsigned r) {
        if (x < 3 || r < 3 || x + 4 > w || r + 4 > h) return false;
        const unsigned x0 = x - 3, y0 = r - 3, x1 = x + 4, y1 = r + 4;
        return ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0] == 49;
    };

    /* the parts */
    std::vector<int> &lab = lab_, &q = q_;
    lab.assign(n, 0);
    int best = 0, best_core = 0, best_low = -1;
    int id = 0;
    for (size_t s = 0; s < n; s++) {
        if (!m[s] || lab[s]) continue;
        id++;
        q.clear();
        q.push_back((int)s);
        lab[s] = id;
        unsigned x0 = w, y0 = h, x1 = 0, y1 = 0, cores = 0;
        int low = (int)s;
        for (size_t i = 0; i < q.size(); i++) {
            const int p = q[i], px = p % (int)w, py = p / (int)w;
            x0 = std::min(x0, (unsigned)px); x1 = std::max(x1, (unsigned)px);
            y0 = std::min(y0, (unsigned)py); y1 = std::max(y1, (unsigned)py);
            if (py > low / (int)w) low = p;
            if (core(px, py)) cores++;
            for (int dy = -1; dy <= 1; dy++)
                for (int dx = -1; dx <= 1; dx++) {
                    const int x = px + dx, yy = py + dy;
                    if (x < 0 || yy < 0 || x >= (int)w || yy >= (int)h) continue;
                    const int r = yy * (int)w + x;
                    if (m[r] && !lab[r]) { lab[r] = id; q.push_back(r); }
                }
        }
        const unsigned area = q.size(), bw = x1 - x0 + 1, bh = y1 - y0 + 1;
        if (area < 250 || area > 20000 || bw < 16 || bw > 400 || bh < 16 || bh > 300 || cores < 30) continue;
        if (area * 100 >= bw * bh * 65) continue;   /* a filled box: a road shield */
        if ((int)cores > best_core) { best = id; best_core = cores; best_low = low; }
    }
    if (!best) return none;

    /* its ends: farthest from the lowest pixel, then farthest from that */
    std::vector<int> &dist = dist_;
    dist.assign(n, -1);
    const int e1 = bfs(lab, best, w, h, best_low, &dist, nullptr);
    std::fill(dist.begin(), dist.end(), -1);
    const int e2 = bfs(lab, best, w, h, e1, &dist, nullptr);
    auto d2car = [&](int p) {
        const double dx = p % (int)w - (double)c_.car_x, dy = p / (int)w - (double)c_.car_y;
        return dx * dx + dy * dy;
    };
    /* geodesic distance from the stem's end (the end nearer the car) */
    if (d2car(e1) > d2car(e2)) {
        std::fill(dist.begin(), dist.end(), -1);
        bfs(lab, best, w, h, e2, &dist, nullptr);
    }
    int L = 0;
    for (size_t i = 0; i < n; i++)
        if (lab[i] == best) L = std::max(L, dist[i]);
    if (L < 25) return none;
    /* centroids of bands of that distance: the head's corners do not move them */
    double cx[4] = {0}, cy[4] = {0}, cn[4] = {0};
    const float band[4][2] = {{0, 0.15f}, {0.25f, 0.4f}, {0.55f, 0.7f}, {0.85f, 1.01f}};
    for (size_t i = 0; i < n; i++) {
        if (lab[i] != best) continue;
        const float f = (float)dist[i] / L;
        for (int k = 0; k < 4; k++)
            if (f >= band[k][0] && f < band[k][1]) cx[k] += i % w, cy[k] += i / w, cn[k]++;
    }
    for (int k = 0; k < 4; k++) {
        if (!cn[k]) return none;
        cx[k] /= cn[k], cy[k] /= cn[k];
    }
    const double ax = cx[1] - cx[0], ay = cy[1] - cy[0], bx = cx[3] - cx[2], by = cy[3] - cy[2];
    angle_ = (float)(std::atan2(ax * by - ay * bx, ax * bx + ay * by) * 180 / M_PI);
    Reading r;
    r.maneuver = turn_label(angle_);
    r.score = 1;
    return r;
}

bool find_roundabout(const std::vector<uint8_t> &fg, unsigned w, unsigned h, int *exit_deg, Rect *hole)
{
    if (w < 16 || h < 16 || fg.size() < (size_t)w * h)
        return false;
    /* background reached from the edge */
    std::vector<uint8_t> seen((size_t)w * h, 0);
    std::vector<unsigned> st;
    auto push = [&](unsigned x, unsigned y) {
        const size_t i = (size_t)y * w + x;
        if (!fg[i] && !seen[i]) { seen[i] = 1; st.push_back((unsigned)i); }
    };
    for (unsigned x = 0; x < w; x++) push(x, 0), push(x, h - 1);
    for (unsigned y = 0; y < h; y++) push(0, y), push(w - 1, y);
    while (!st.empty()) {
        const unsigned i = st.back(); st.pop_back();
        const unsigned x = i % w, y = i / w;
        if (x > 0) push(x - 1, y);
        if (x + 1 < w) push(x + 1, y);
        if (y > 0) push(x, y - 1);
        if (y + 1 < h) push(x, y + 1);
    }
    /* the largest enclosed background */
    size_t best = 0;
    double bx = 0, by = 0;
    unsigned x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    for (unsigned sy = 0; sy < h; sy++)
        for (unsigned sx = 0; sx < w; sx++) {
            const size_t si = (size_t)sy * w + sx;
            if (fg[si] || seen[si]) continue;
            size_t n = 0;
            double ax = 0, ay = 0;
            unsigned lx = sx, ly = sy, hx = sx, hy = sy;
            seen[si] = 2;
            st.push_back((unsigned)si);
            while (!st.empty()) {
                const unsigned i = st.back(); st.pop_back();
                const unsigned x = i % w, y = i / w;
                n++, ax += x, ay += y;
                lx = std::min(lx, x), hx = std::max(hx, x), ly = std::min(ly, y), hy = std::max(hy, y);
                const unsigned nb[4][2] = {{x - 1, y}, {x + 1, y}, {x, y - 1}, {x, y + 1}};
                for (const auto &q : nb) {
                    if (q[0] >= w || q[1] >= h) continue;
                    const size_t j = (size_t)q[1] * w + q[0];
                    /* a digit's ink inside the hole splits nothing: holes merge round it via the ink's box below */
                    if (!fg[j] && !seen[j]) { seen[j] = 2; st.push_back((unsigned)j); }
                }
            }
            if (n > best) best = n, bx = ax / n, by = ay / n, x0 = lx, y0 = ly, x1 = hx, y1 = hy;
        }
    if (best < (size_t)w * h / 50)
        return false;
    /* the hole's radius from its box (a digit inside takes area, not extent) */
    const double r = 0.25 * ((x1 - x0 + 1) + (y1 - y0 + 1));
    const double cx = 0.5 * (x0 + x1), cy = 0.5 * (y0 + y1);
    (void)bx, (void)by;
    double sx = 0, sy = 0;
    size_t n = 0;
    for (unsigned y = 0; y < h; y++)
        for (unsigned x = 0; x < w; x++) {
            if (!fg[(size_t)y * w + x]) continue;
            const double dx = x - cx, dy = cy - y;   /* up positive */
            const double d = std::sqrt(dx * dx + dy * dy);
            if (d < 1.9 * r) continue;
            const double a = std::atan2(dx, dy) * 180.0 / M_PI;   /* 0 up, +90 right */
            if (std::fabs(std::fabs(a) - 180.0) < 35.0) continue;   /* the entry, from below */
            sx += dx / d, sy += dy / d, n++;
        }
    if (n < 6)
        return false;
    *exit_deg = (int)std::lround(std::atan2(sx, sy) * 180.0 / M_PI);
    hole->x = x0, hole->y = y0, hole->w = x1 - x0 + 1, hole->h = y1 - y0 + 1;
    return true;
}

bool ring_of_arcs(const std::vector<uint8_t> &fg, unsigned w, unsigned h, Rect *middle)
{
    *middle = Rect{0, 0, 0, 0};
    if (w < 16 || h < 16 || fg.size() < (size_t)w * h)
        return false;
    struct Part { std::vector<unsigned> px; int x0, y0, x1, y1; };
    std::vector<Part> parts;
    std::vector<uint8_t> seen(fg.size(), 0);
    int x0 = (int)w, y0 = (int)h, x1 = -1, y1 = -1;
    for (unsigned s = 0; s < w * h; s++) {
        if (!fg[s] || seen[s]) continue;
        Part p{{s}, (int)w, (int)h, -1, -1};
        seen[s] = 1;
        for (size_t i = 0; i < p.px.size(); i++) {
            const int x = (int)(p.px[i] % w), y = (int)(p.px[i] / w);
            p.x0 = std::min(p.x0, x), p.x1 = std::max(p.x1, x), p.y0 = std::min(p.y0, y), p.y1 = std::max(p.y1, y);
            for (int d = 0; d < 9; d++) {
                const int nx = x + d % 3 - 1, ny = y + d / 3 - 1;
                if (nx < 0 || ny < 0 || nx >= (int)w || ny >= (int)h) continue;
                const unsigned j = (unsigned)ny * w + (unsigned)nx;
                if (fg[j] && !seen[j]) seen[j] = 1, p.px.push_back(j);
            }
        }
        if (p.px.size() < 8) continue;   /* (noise) */
        x0 = std::min(x0, p.x0), x1 = std::max(x1, p.x1), y0 = std::min(y0, p.y0), y1 = std::max(y1, p.y1);
        parts.push_back(std::move(p));
    }
    const int bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (parts.empty() || bh * 100 < (int)h * 28 || bw * 100 < bh * 82 || bh * 100 < bw * 82)
        return false;
    const double cx = 0.5 * (x0 + x1), cy = 0.5 * (y0 + y1), r = 0.25 * (bw + bh);
    /* every part is the ring's (in its band) or the number's (inside it); one across both is another icon */
    std::vector<uint8_t> round(72, 0);
    int mx0 = (int)w, my0 = (int)h, mx1 = -1, my1 = -1;
    for (const Part &p : parts) {
        double in = 1e9, out = 0;
        for (unsigned i : p.px) {
            const double d = std::hypot(i % w - cx, i / w - cy) / r;
            in = std::min(in, d), out = std::max(out, d);
        }
        if (out < 0.66) {
            mx0 = std::min(mx0, p.x0), mx1 = std::max(mx1, p.x1), my0 = std::min(my0, p.y0), my1 = std::max(my1, p.y1);
            continue;
        }
        if (in < 0.42) return false;
        for (unsigned i : p.px) round[(size_t)((std::atan2(i / w - cy, i % w - cx) + M_PI) / (2 * M_PI) * 71.999)] = 1;
    }
    if (std::count(round.begin(), round.end(), 1) < 58)   /* four fifths of the way round */
        return false;
    if (mx1 >= 0) *middle = Rect{(unsigned)mx0, (unsigned)my0, (unsigned)(mx1 - mx0 + 1), (unsigned)(my1 - my0 + 1)};
    return true;
}

IconShape icon_shape(const std::vector<uint8_t> &fg, unsigned w, unsigned h)
{
    if (w < 16 || h < 16 || fg.size() < (size_t)w * h)
        return IconShape::Arrow;
    const size_t n = (size_t)w * h;
    /* the background in parts: part 1 reaches the edge, the others are holes */
    struct Hole { size_t n; unsigned x0, y0, x1, y1; };
    std::vector<uint8_t> out(n, 0), seen(n, 0);
    std::vector<Hole> holes;
    std::vector<unsigned> st;
    auto fill = [&](unsigned s, bool outside) {
        Hole q{0, w, h, 0, 0};
        seen[s] = 1;
        st.assign(1, s);
        while (!st.empty()) {
            const unsigned i = st.back(), x = i % w, y = i / w;
            st.pop_back();
            out[i] = outside;
            q.n++;
            q.x0 = std::min(q.x0, x), q.x1 = std::max(q.x1, x), q.y0 = std::min(q.y0, y), q.y1 = std::max(q.y1, y);
            auto go = [&](bool in, unsigned j) { if (in && !fg[j] && !seen[j]) seen[j] = 1, st.push_back(j); };
            go(x > 0, i - 1), go(x + 1 < w, i + 1), go(y > 0, i - w), go(y + 1 < h, i + w);
        }
        return q;
    };
    for (unsigned i = 0; i < n; i++)
        if ((i < w || i >= n - w || i % w == 0 || i % w == w - 1) && !fg[i] && !seen[i]) fill(i, true);
    for (unsigned i = 0; i < n; i++)
        if (!fg[i] && !seen[i]) holes.push_back(fill(i, false));
    /* the largest circle inside the silhouette (chamfer distance, 3 a pixel) */
    std::vector<int> d(n);
    int top = 0;
    size_t at = 0;
    for (size_t i = 0; i < n; i++) d[i] = out[i] ? 0 : 1 << 20;
    auto near = [&](size_t i, long x, long y, int c) { d[i] = std::min(d[i], (x < 0 || y < 0 || x >= (long)w || y >= (long)h ? 0 : d[(size_t)y * w + x]) + c); };
    for (long y = 0; y < (long)h; y++)
        for (long x = 0; x < (long)w; x++) { const size_t i = (size_t)y * w + x; near(i, x - 1, y, 3), near(i, x, y - 1, 3), near(i, x - 1, y - 1, 4), near(i, x + 1, y - 1, 4); }
    for (long y = (long)h - 1; y >= 0; y--)
        for (long x = (long)w - 1; x >= 0; x--) {
            const size_t i = (size_t)y * w + x;
            near(i, x + 1, y, 3), near(i, x, y + 1, 3), near(i, x + 1, y + 1, 4), near(i, x - 1, y + 1, 4);
            if (d[i] > top) top = d[i], at = i;
        }
    const double r = top / 3.0;
    if (r < 0.12 * h)
        return IconShape::Arrow;   /* no disc: strokes */
    /* (several pixels share the largest distance: their middle) */
    double cx = 0, cy = 0, cn = 0;
    for (size_t i = 0; i < n; i++)
        if (d[i] >= top - 1 && std::hypot((double)(i % w) - (double)(at % w), (double)(i / w) - (double)(at / w)) < 0.5 * r) cx += i % w, cy += i / w, cn++;
    cx /= cn, cy /= cn;
    const Hole *ring = nullptr;
    size_t cells = 0, all = 0, most = 0;
    for (const Hole &q : holes) {
        cells += q.n * 200 >= n;
        all += q.n, most = std::max(most, q.n);
        if (std::hypot(0.5 * (q.x0 + q.x1) - cx, 0.5 * (q.y0 + q.y1) - cy) <= 0.35 * r && std::min(q.x1 - q.x0, q.y1 - q.y0) + 1 >= 0.8 * r) ring = &q;
    }
    if (cells >= 3 && most * 10 < all * 6)
        ring = nullptr;   /* 1.8.6: chequers (Waze's destination on CarPlay: a chequered disc): a ring's hole is nearly all of it */
    bool chequers = false;
    if (ring) {
        /* 1.8.12: chequers whose dark squares run together at their corners are one hole too. A ring's is empty all the way
         * round inside its edge (a number stands in its middle); theirs has light squares there */
        const double hx = 0.5 * (ring->x0 + ring->x1), hy = 0.5 * (ring->y0 + ring->y1);
        const double rx = 0.5 * (ring->x1 - ring->x0 + 1), ry = 0.5 * (ring->y1 - ring->y0 + 1);
        size_t band = 0, ink = 0;
        for (unsigned y = ring->y0; y <= ring->y1; y++)
            for (unsigned x = ring->x0; x <= ring->x1; x++) {
                const double e = std::hypot((x - hx) / rx, (y - hy) / ry);
                if (e >= 0.75 && e <= 0.93) band++, ink += fg[(size_t)y * w + x] != 0;
            }
        if (ink * 100 > band * 8) ring = nullptr, chequers = true;
    }
    /* out of the circle: an arm (anywhere but straight down), and how wide the part straight down is, row by row */
    size_t arm = 0;
    std::vector<unsigned> foot;
    for (unsigned y = 0; y < h; y++) {
        unsigned row = 0;
        for (unsigned x = 0; x < w; x++) {
            if (out[(size_t)y * w + x]) continue;
            const double dx = x - cx, dy = y - cy;
            const bool down = dy > 0 && std::fabs(dx) <= 0.47 * dy;   /* 25 degrees */
            if (!down && dx * dx + dy * dy > 1.69 * r * r) arm++;
            if (down && dy > 1.05 * r) row++;
        }
        if (row) foot.push_back(row);
    }
    if (arm >= std::max<size_t>(6, n / 1000)) {
        if (ring) return IconShape::Roundabout;
        return chequers || cells >= 2 ? IconShape::Flag : IconShape::Arrow;
    }
    /* a pin's point gets narrower all the way; a ring's way in is as wide at its end */
    const size_t k = foot.size();
    if (k >= 3 && k >= 0.12 * r && foot[k * 3 / 4] <= 0.65 * foot[k / 4])
        return IconShape::Pin;
    return ring ? IconShape::Roundabout : chequers || cells >= 2 ? IconShape::Flag : IconShape::Arrow;
}

static bool dark_run(const uint8_t *row, unsigned w, int *l, int *r)
{
    int best_l = -1, best_r = -1, cur_l = -1, last = -100;
    for (unsigned x = 0; x < w; x++) {
        if (row[x] > 24)
            continue;
        if ((int)x - last > 9)
            cur_l = (int)x;
        last = (int)x;
        if (last - cur_l > best_r - best_l)
            best_l = cur_l, best_r = last;
    }
    if (best_l < 0)
        return false;
    *l = best_l, *r = best_r;
    return true;
}

CardPlace locate_card(const uint8_t *y, unsigned w, unsigned h)
{
    CardPlace p;
    int l1, r1, l2, r2;
    if (!y || h <= 26 || !dark_run(y + (size_t)22 * w, w, &l1, &r1) || !dark_run(y + (size_t)26 * w, w, &l2, &r2))
        return p;
    const int wd = r2 - l2 + 1;
    if (wd < 380 || wd > 900 || std::abs(l1 - l2) > 12 || std::abs(r1 - r2) > 12)
        return p;
    p.left = l2, p.width = wd;
    return p;
}

std::vector<CardPlace> locate_cards(const uint8_t *y, unsigned w, unsigned h)
{
    std::vector<CardPlace> out;
    if (!y || w < 400)
        return out;
    auto run = [&](unsigned row, int *l, int *r) {
        return dark_run(y + (size_t)row * w, w, l, r) && *r - *l + 1 >= 380 && *r - *l + 1 <= 900;
    };
    const unsigned kTop = 13;   /* the card's first row where it usually stands (test/data) */
    bool in = false;
    for (unsigned row = 8; row + 190 < h && out.size() < 6; row += 2) {
        int l, r, l2, r2;
        const bool now = run(row, &l, &r) && run(row + 4, &l2, &r2);
        if (!now || in) { in = now; continue; }
        in = true;
        /* its first row, at the run's middle: the corners are round */
        const unsigned mid = (unsigned)(l2 + r2) / 2;
        unsigned top = row;
        while (top > 0 && row - top < 40 && y[(size_t)(top - 1) * w + mid] <= 24) top--;
        /* an edge above it: other than the card's black, or black much wider (a bar) */
        if (top >= 4) {
            const uint8_t *up = y + (size_t)(top - 4) * w;
            unsigned dark = 0;
            for (int x = l2 + 40; x < r2 - 40; x++) dark += up[x] <= 24;
            int ul, ur;
            const bool wide = dark_run(up, w, &ul, &ur) && (ul < l2 - 60 || ur > r2 + 60);
            if (dark * 2 > (unsigned)(r2 - l2 - 80) && !wide) continue;
        }
        if (top + 190 >= h || !run(top + 9, &l, &r) || !run(top + 13, &l2, &r2)) continue;
        CardPlace p;
        p.left = l2, p.width = r2 - l2 + 1, p.top = (int)top - (int)kTop;
        if (p.top > 5) out.push_back(p);   /* (at its usual place: locate_card's) */
    }
    return out;
}

Rect place_rect(const Rect &r, const CardPlace &p)
{
    const float s = p.width / 522.0f;
    Rect o;
    const long x = std::lround(p.left + ((long)r.x - 141) * s);
    o.x = (unsigned)std::max(0L, x);
    o.y = (unsigned)(p.top + std::lround(r.y * s));
    o.w = (unsigned)std::max(1L, std::lround(r.w * s));
    o.h = (unsigned)std::max(1L, std::lround(r.h * s));
    return o;
}

CardConfig place_card(const CardConfig &base, const CardPlace &p)
{
    CardConfig c;
    c.icon = place_rect(base.icon, p);
    c.dist = place_rect(base.dist, p);
    c.plain = place_rect(base.plain, p);
    c.street = place_rect(base.street, p);
    return c;
}

/* BCS NAV 1.8.2: g's letters whose middle is in rows a to b kept, those of the lines above and below painted over: a
 * y's tail reaches past the next line's tops */
static void keep_line(Gray *g, int bg, unsigned a, unsigned b)
{
    const int w = (int)g->w, h = (int)g->h;
    std::vector<uint8_t> seen(g->px.size(), 0);
    std::vector<int> part;
    for (int s = 0; s < w * h; s++) {
        if (seen[s] || std::abs((int)g->px[s] - bg) <= 60)
            continue;
        part.assign(1, s);
        seen[s] = 1;
        int y0 = h, y1 = 0;
        for (size_t i = 0; i < part.size(); i++) {
            const int x = part[i] % w, y = part[i] / w;
            y0 = std::min(y0, y), y1 = std::max(y1, y);
            for (int dy = -1; dy <= 1; dy++)
                for (int dx = -1; dx <= 1; dx++) {
                    const int nx = x + dx, ny = y + dy, j = ny * w + nx;
                    if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j] || std::abs((int)g->px[j] - bg) <= 60) continue;
                    seen[j] = 1;
                    part.push_back(j);
                }
        }
        const int mid = (y0 + y1) / 2;
        if (mid >= (int)a && mid < (int)b)
            continue;
        for (int p : part)
            for (int dy = -1; dy <= 1; dy++)
                for (int dx = -1; dx <= 1; dx++) {
                    const int nx = p % w + dx, ny = p / w + dy;
                    if (nx >= 0 && ny >= 0 && nx < w && ny < h && !(std::abs((int)g->px[ny * w + nx] - bg) > 60 && seen[ny * w + nx] == 0)) g->px[ny * w + nx] = (uint8_t)bg;
                }
    }
}

/* BCS NAV 1.8.28: whether rows y0 to y1 of y (columns x0 to x1) are a row of lane arrows: two or more tall shapes, wide
 * apart, with nothing or a small mark between them. Letters stand far closer. s: the card's scale. */
struct LaneShape { unsigned l, r; bool tall; int peak; };   /* r: past its last column */
static bool lane_row(const uint8_t *y, unsigned w, unsigned y0, unsigned y1, unsigned x0, unsigned x1, int bg, float s, std::vector<LaneShape> *out)
{
    out->clear();
    if (y1 <= y0 || (y1 - y0) < 28 * s || (y1 - y0) > 70 * s) return false;
    for (unsigned x = x0; x < x1; x++) {
        int peak = 0;
        for (unsigned row = y0; row < y1; row++) peak = std::max(peak, (int)y[(size_t)row * w + x] - bg);
        if (peak <= 50) continue;
        if (!out->empty() && x == out->back().r) out->back().r = x + 1, out->back().peak = std::max(out->back().peak, peak);
        else out->push_back(LaneShape{x, x + 1, false, peak});
    }
    if (out->size() < 2 || out->size() > 32) return false;
    unsigned tall = 0, last = 0;
    for (size_t i = 0; i < out->size(); i++) {
        LaneShape &a = (*out)[i];
        if (a.r - a.l > 64 * s || (i && a.l - (*out)[i - 1].r < 6 * s)) return false;
        unsigned top = y1, foot = y0;
        for (unsigned row = y0; row < y1; row++)
            for (unsigned x = a.l; x < a.r; x++)
                if ((int)y[(size_t)row * w + x] - bg > 50) { top = std::min(top, row), foot = row; break; }
        a.tall = foot + 1 - top >= (y1 - y0) * 0.6f;
        if (!a.tall) {
            if (a.r - a.l > 10 * s) return false;   /* a mark between two lanes is a thin one */
            continue;
        }
        const unsigned mid = (a.l + a.r) / 2;
        if (tall && mid - last < 30 * s) return false;
        last = mid, tall++;
    }
    return tall >= 2;
}

/* BCS NAV 1.8.2: the street's lines, all of them (1.2.0 read one strip 60 rows high: of a name in two to four lines
 * one, or none). From under the distance to the card's end (its left margin no longer plain: the edge, or the line
 * before the next panel), the rows with ink are the lines; each is read on its own, joined by spaces. */
std::string CardReader::read_street(const uint8_t *y, unsigned w, unsigned h, int bg)
{
    lines_ = 0;
    const float s = c_.street.w / 510.0f;
    auto px = [&](float v) { return (unsigned)std::max(1L, std::lround(v * s)); };
    const unsigned x0 = c_.street.x, x1 = std::min(w, x0 + c_.street.w);
    const unsigned icon_x1 = std::min(x1, c_.icon.x + c_.icon.w), top0 = c_.icon.y, mx1 = x0 - std::min(x0, px(2)), mx0 = x0 - std::min(x0, px(7));
    if (x1 <= x0 + px(100) || top0 >= h)
        return "";
    auto ink = [&](unsigned x, unsigned row) { return std::abs((int)y[(size_t)row * w + x] - bg) > 90; };
    /* the card's end, by the black between its edge and the text (1.8.8: it was 11 px further right, where the text and the
     * road's sign begin on the car: the end was found at the first line, so no road at all) */
    unsigned end = std::min(h, top0 + px(300));
    for (unsigned row = top0 + px(20); row < end; row++)
        for (unsigned x = mx0; x < mx1; x++)
            if (std::abs((int)y[(size_t)row * w + x] - bg) > 24) { end = row; break; }
    /* the distance's last row (the first tall band right of the icon), and the icon's */
    unsigned dist_end = top0 + px(74), icon_end = top0;
    {
        unsigned from = 0;
        bool in = false;
        for (unsigned row = top0; row < std::min(end, top0 + px(110)); row++) {
            bool any = false;
            for (unsigned x = std::max(icon_x1, c_.dist.x); x < x1 && !any; x++) any = ink(x, row);
            if (any && !in) from = row, in = true;
            if (!any && in) {
                in = false;
                if (row - from >= px(18)) { dist_end = row; break; }
            }
        }
        unsigned blank = 0;
        bool seen = false;
        for (unsigned row = top0; row < std::min(end, top0 + px(110)) && blank < px(3); row++) {
            bool any = false;
            for (unsigned x = x0 + px(10); x < icon_x1 && !any; x++) any = ink(x, row);
            if (any) seen = true, icon_end = row + 1, blank = 0;
            else if (seen) blank++;
        }
    }
    const unsigned y0 = dist_end + 1;
    if (y0 + px(12) >= end)
        return "";
    Gray g;
    Rect r;
    r.x = x0, r.y = y0, r.w = x1 - x0, r.h = end - y0;
    if (!crop(y, w, h, r, &g))
        return "";
    for (unsigned row = 0; row < g.h && y0 + row < icon_end; row++)   /* a line may stand beside the icon's foot */
        std::fill(g.px.begin() + (size_t)row * g.w, g.px.begin() + (size_t)row * g.w + (icon_x1 - x0), (uint8_t)bg);
    std::vector<unsigned> n(g.h, 0);
    for (unsigned row = 0; row < g.h; row++)
        for (unsigned x = 0; x < g.w; x++)
            n[row] += std::abs((int)g.px[(size_t)row * g.w + x] - bg) > 90;
    struct Band { unsigned a, b; };
    std::vector<Band> bands;
    for (unsigned a = 0; a < g.h;) {
        if (!n[a]) { a++; continue; }
        unsigned b = a;
        while (b < g.h && n[b]) b++;
        if (!bands.empty() && (b - a < px(10) || bands.back().b - bands.back().a < px(10)) && a - bands.back().b <= px(4) &&
            b - bands.back().a <= px(44))
            bands.back().b = b;   /* dots and accents with their line */
        else
            bands.push_back(Band{a, b});
        a = b;
    }
    for (size_t i = 0; i < bands.size() && bands.size() < 8; i++)   /* lines whose letters meet (a g over an h) */
        if (bands[i].b - bands[i].a > px(50)) {
            unsigned cut = bands[i].a + px(24);
            for (unsigned k = cut; k < std::min(bands[i].b - px(12), bands[i].a + px(50)); k++)
                if (n[k] < n[cut]) cut = k;
            const Band rest{cut, bands[i].b};
            bands[i].b = cut;
            bands.insert(bands.begin() + i + 1, rest);
        }
    std::string out;
    bool lost = false;
    for (size_t i = 0; i < bands.size() && lines_ < 4; i++) {
        if (bands[i].b - bands[i].a < px(12))
            continue;
        std::vector<LaneShape> lanes;   /* 1.8.28: the lanes are not a line of the road's name */
        if (bg < 128 && lane_row(g.px.data(), g.w, bands[i].a, bands[i].b, 0, g.w, bg, s, &lanes))
            break;
        lines_++;
        Rect lr;
        lr.x = 0, lr.w = g.w, lr.y = bands[i].a - std::min(bands[i].a, px(9)), lr.h = std::min(g.h, bands[i].b + px(9)) - lr.y;
        Gray lg;
        if (!crop(g.px.data(), g.w, g.h, lr, &lg))
            continue;
        keep_line(&lg, bg, bands[i].a - lr.y, bands[i].b - lr.y);
        blank_shield(&lg);
        const std::string t = street_.read_words(lg, kStreetMin);
        if (t.empty()) { lost = true; continue; }
        if (lost) out += out.empty() ? "\u2026 " : " \u2026 ";
        else if (!out.empty()) out += " ";
        lost = false;
        out += t;
    }
    if (lost && !out.empty()) out += " \u2026";
    return out;
}

Reading CardReader::read(const uint8_t *y, unsigned w, unsigned h)
{
    angle_ = 0;
    text_.clear();
    Reading none;
    Gray g;
    if (!crop(y, w, h, c_.plain, &g)) return none;
    const auto mm = std::minmax_element(g.px.begin(), g.px.end());
    if (*mm.second - *mm.first > 24) return none;   /* not the card's plain background */
    const int bg = (*mm.first + *mm.second) / 2;
    if (*mm.first > 20 && *mm.second < 235) return none;   /* the card is black (night) or white (day), the map neither */
    std::vector<uint8_t> fg;
    if (!crop(y, w, h, c_.icon, &g) || !binarise_fg(g, &fg)) return none;
    for (size_t i = 0; i < fg.size(); i++) g.px[i] = fg[i] ? 255 : 0;
    /* 1.8.7: rings and the destination are looked for up to the distance's first digit: they are wider than an arrow and
     * were cut at the right */
    Rect wide = c_.icon;
    wide.w = std::min(wide.w + wide.w * 16 / 85, w - wide.x);
    Gray wg;
    std::vector<uint8_t> wfg;
    if (!crop(y, w, h, wide, &wg) || !binarise_fg(wg, &wfg)) return none;
    for (size_t i = 0; i < wfg.size(); i++) wg.px[i] = wfg[i] ? 255 : 0;
    const IconShape shape = icon_shape(wfg, wg.w, wg.h);   /* 1.8.5 */
    ink_ = wfg, ink_w_ = wg.w;
    MapArrowConfig mc;
    mc.car_x = g.w / 2;
    mc.car_y = g.h - 1;
    mc.skip_top_pct = 0;
    MapArrowReader arrow(mc);
    Reading r = arrow.read(g.px.data(), g.w, g.h);
    angle_ = arrow.angle();
    if (shape == IconShape::Pin) r.maneuver = "straight", r.score = 1;   /* (a filled pin is no arrow: still a card) */
    Rect middle{0, 0, 0, 0};
    const bool arcs = ring_of_arcs(wfg, wg.w, wg.h, &middle);   /* 1.8.7 */
    if (arcs) r.maneuver = "straight", r.score = 1;
    if (r.maneuver.empty()) return none;
    /* the card's fork (keep, exit) reads 50 degrees, its turn 83 (the car,
     * 2026-11-04); the map's perspective flattens turns, so only here */
    r.maneuver = turn_label(angle_, 65);
    if (arcs) {
        r.roundabout = true;
        r.exit_deg = kExitUnknown;
        if (middle.w) {   /* the number alone, with room round it */
            Gray d(middle.w + 12, middle.h + 12);
            for (unsigned yy = 0; yy < middle.h; yy++)
                for (unsigned x = 0; x < middle.w; x++) d.px[(size_t)(yy + 6) * d.w + x + 6] = wg.px[(size_t)(middle.y + yy) * wg.w + middle.x + x];
            const std::string t = rec_.read_text(d);
            if (!t.empty() && t.size() <= 2 && t.find_first_not_of("0123456789") == std::string::npos) r.exit_no = std::atoi(t.c_str());
        }
        /* BMW's guidance by the exit's number; _left: traffic on the left (the card is at the driver's side) */
        r.maneuver = r.exit_no > 0 ? (c_.icon.x > w / 2 ? "roundabout_left_" : "roundabout_") + std::to_string(r.exit_no) : "straight";
        r.exit_by_number = r.exit_no > 0;
    } else if (shape == IconShape::Pin || shape == IconShape::Flag) {
        r.maneuver = "arrive";   /* 1.8.5: Waze's destination (its pin was read as a ring: a roundabout) */
    } else {   /* BCS NAV: a roundabout: its exit's turn for the label, the exit's number read in its ring */
        int ed = 0;
        Rect hole;
        if (shape == IconShape::Roundabout && find_roundabout(wfg, wg.w, wg.h, &ed, &hole)) {
            r.roundabout = true;
            r.exit_deg = ed;
            r.maneuver = std::abs(ed) > 150 ? (ed > 0 ? "uturn_right" : "uturn_left") : turn_label((float)ed, 65);
            Gray hg;
            if (crop(wg.px.data(), wg.w, wg.h, hole, &hg)) {
                const std::string t = rec_.read_text(hg);
                if (!t.empty() && t.size() <= 2 && t.find_first_not_of("0123456789") == std::string::npos) r.exit_no = std::atoi(t.c_str());
            }
            /* 1.8.24: Waze writes the exit's number in the ring: that is what our card shows (BMW's guidance by it too).
             * The arm read round the ring pointed the wrong way on the car (2026-12-21), so our card never draws it: the
             * ring with the number, or the plain ring when no number is read. */
            r.exit_by_number = true;
            if (r.exit_no > 0)
                r.maneuver = (c_.icon.x > w / 2 ? "roundabout_left_" : "roundabout_") + std::to_string(r.exit_no);
        }
    }
    if (crop(y, w, h, c_.dist, &g)) {
        text_ = rec_.read_text(g);
        r.distance = parse_distance(text_);
    }
    if (has_street_)
        r.street = read_street(y, w, h, bg);
    return r;
}

std::string CardReader::icon_text() const
{
    std::string s;
    if (!ink_w_) return s;
    for (size_t y = 2; y < ink_.size() / ink_w_; y += 4) {
        if (!s.empty()) s += '/';
        for (unsigned x = 2; x < ink_w_; x += 16) {
            int v = 0;
            for (unsigned k = 0; k < 4; k++) v = v * 2 + (x + 4 * k < ink_w_ && ink_[y * ink_w_ + x + 4 * k]);
            s += "0123456789abcdef"[v];
        }
    }
    return s;
}

/* "150 m", "1.2 km" in metres; -1: neither */
static double metres(const std::string &s)
{
    double v = 0;
    char u[4] = "", tail;
    if (std::sscanf(s.c_str(), "%lf %3[a-z]%c", &v, u, &tail) != 2) return -1;
    return !std::strcmp(u, "m") ? v : !std::strcmp(u, "km") ? v * 1000 : -1;
}

bool is_destination(const Reading &r, const std::string &dist_left)
{
    if (!r.roundabout || r.exit_deg == kExitUnknown) return false;
    const double a = metres(r.distance), b = metres(dist_left);
    return a >= 0 && b >= 0 && a <= 1000 && b <= 1000 && std::fabs(a - b) <= 30;
}

bool parse_route_uv(const std::string &s, RouteBounds *b)
{
    int v[4];
    char tail;
    if (std::sscanf(s.c_str(), "%d,%d,%d,%d%c", &v[0], &v[1], &v[2], &v[3], &tail) != 4)
        return false;
    for (int x : v)
        if (x < 0 || x > 255)
            return false;
    if (v[0] > v[1] || v[2] > v[3])
        return false;
    b->umin = v[0], b->umax = v[1], b->vmin = v[2], b->vmax = v[3];
    return true;
}

unsigned route_pixels(const uint8_t *atlas, unsigned w, unsigned h, const RouteBounds &b)
{
    if (!b.set())
        return 0;
    const uint8_t *uv = atlas + (size_t)w * h;   /* row r: U in columns 0..w/2-1, V after */
    unsigned n = 0;
    for (unsigned cy = 0; cy < h / 2; cy += 4)
        for (unsigned cx = 0; cx < w / 2; cx += 4) {
            const int u = uv[(size_t)cy * w + cx], v = uv[(size_t)cy * w + w / 2 + cx];
            if (u >= b.umin && u <= b.umax && v >= b.vmin && v <= b.vmax && atlas[(size_t)2 * cy * w + 2 * cx] >= b.ymin)
                n++;
        }
    return n;
}

int route_state(const uint8_t *atlas, unsigned w, unsigned h, const RouteBounds &b)
{
    return b.set() ? route_pixels(atlas, w, h, b) >= b.min_px : -1;
}

bool write_map_dump(const std::string &base, const uint8_t *atlas, unsigned w, unsigned h, bool ppm)
{
    const uint8_t *uv = atlas + (size_t)w * h;
    FILE *f = open_dump(base + ".yuv", true);
    bool ok = f && std::fwrite(atlas, 1, (size_t)w * h, f) == (size_t)w * h;
    for (unsigned plane = 0; ok && plane < 2; plane++)
        for (unsigned r = 0; ok && r < h / 2; r++)
            ok = std::fwrite(uv + (size_t)r * w + plane * (w / 2), 1, w / 2, f) == w / 2;
    if (f) ok = std::fclose(f) == 0 && ok;
    if (!ppm) return ok;
    f = ok ? open_dump(base + ".ppm", true) : nullptr;
    ok = f && std::fprintf(f, "P6\n%u %u\n255\n", w, h) > 0;
    std::vector<uint8_t> row((size_t)w * 3);
    for (unsigned y = 0; ok && y < h; y++) {
        for (unsigned x = 0; x < w; x++) {
            const size_t c = (size_t)(y / 2) * w + x / 2;
            const double Y = atlas[(size_t)y * w + x], U = uv[c] - 128.0, V = uv[c + w / 2] - 128.0;
            const double rgb[3] = {Y + 1.402 * V, Y - 0.344136 * U - 0.714136 * V, Y + 1.772 * U};
            for (int k = 0; k < 3; k++)
                row[(size_t)x * 3 + k] = (uint8_t)std::lround(std::min(255.0, std::max(0.0, rgb[k])));
        }
        ok = std::fwrite(row.data(), 1, row.size(), f) == row.size();
    }
    if (f) ok = std::fclose(f) == 0 && ok;
    return ok;
}

}  // namespace woc

namespace woc {

std::string parse_arrival(const std::string &text)
{
    static const std::regex re("^\\s*([0-9]{1,2})[^0-9]{1,2}([0-9]{2})(?:\\s*([AaPp])\\.?[Mm])?");
    std::smatch m;
    if (!std::regex_search(text, m, re))
        return "";
    int h = std::atoi(m[1].str().c_str());
    const int mi = std::atoi(m[2].str().c_str());
    if (m[3].matched) {
        const bool pm = m[3].str() == "P" || m[3].str() == "p";
        if (h < 1 || h > 12) return "";
        h = h % 12 + (pm ? 12 : 0);
    }
    if (h < 0 || h > 23 || mi < 0 || mi > 59)
        return "";
    char b[32];
    std::snprintf(b, sizeof b, m[3].matched ? "%02d:%02d" : "%d:%02d", h, mi);
    return b;
}

std::string parse_remaining(const std::string &text)
{
    static const std::regex hm("([0-9]{1,2})\\s*h[a-z]*[^0-9]{0,3}([0-9]{1,2})\\s*m");
    static const std::regex h_only("^\\s*([0-9]{1,2})\\s*h(?:r|rs|our|ours)?\\b");
    static const std::regex m_only("^\\s*([0-9]{1,3})\\s*(?:min|\u5206)");
    /* 1.8.6: Chinese: "1 \u5c0f\u65f6 5 \u5206\u949f": the hours' own characters are not read, so only that something stands there */
    static const std::regex zh_hm("^\\s*([0-9]{1,2})[^0-9]{2,16}([0-9]{1,2})\\s*\u5206");
    /* 1.8.19: Waze from an hour on: "2:38 hrs" (its colon read as ':', '?', '.' or not at all) */
    static const std::regex hcolon("^\\s*([0-9]{1,2})\\s*[:?.]?\\s*([0-9]{2})\\s*h(?:r|rs|our|ours)?\\b");
    std::smatch m;
    if (std::regex_search(text, m, hm) || std::regex_search(text, m, zh_hm) || std::regex_search(text, m, hcolon)) {
        const int h = std::atoi(m[1].str().c_str()), mi = std::atoi(m[2].str().c_str());
        if (mi > 59) return "";
        char b[32];
        std::snprintf(b, sizeof b, "%d h %02d", h, mi);
        return b;
    }
    if (std::regex_search(text, m, h_only))
        return m[1].str() + " h 00";
    if (std::regex_search(text, m, m_only))
        return m[1].str() + " min";
    return "";
}

std::string parse_dist_left(const std::string &text)
{
    static const std::regex re("([0-9]{1,4}(?:[.,][0-9])?)\\s*(km|mi|ft|m|\u516c\u91cc|\u5343\u7c73|\u516c\u5c3a|\u7c73)\\s*$");
    std::smatch m;
    if (!std::regex_search(text, m, re))
        return "";
    std::string n = m[1].str();
    std::replace(n.begin(), n.end(), ',', '.');
    const std::string u = m[2].str();
    return n + " " + (u == "\u7c73" || u == "\u516c\u5c3a" ? "m" : u == "\u516c\u91cc" || u == "\u5343\u7c73" ? "km" : u);
}

EtaReading read_eta(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, const Templates *street)
{
    EtaReading e;
    if (!y || !street || !street->ref_h() || !p.found())
        return e;
    const float s = p.width / 522.0f;
    const unsigned lh = (unsigned)std::lround(40 * s), step = 6;
    Rect r;
    r.x = (unsigned)std::max(0, p.left + 6);
    r.w = (unsigned)std::lround(p.width * 0.8f);
    if (r.x + r.w > w) r.w = w - r.x;
    const Recogniser rec(street, Rect(), Rect());
    for (unsigned top = 400; top + 2 * lh <= h; top += step) {
        r.y = top, r.h = lh;
        Gray g;
        if (!crop(y, w, h, r, &g))
            break;
        const std::string a = parse_arrival(rec.read_text(g));
        if (a.empty())
            continue;
        e.arrival = a;
        for (unsigned d = lh * 3 / 4; d <= lh * 3 / 2 && top + d + lh <= h; d += step) {
            r.y = top + d;
            if (crop(y, w, h, r, &g)) {
                const std::string t = rec.read_text(g);
                e.remaining = parse_remaining(t);
                e.dist_left = parse_dist_left(t);   /* 1.8.19: the km even when the time left is not read */
                if (!e.remaining.empty() || !e.dist_left.empty())
                    break;
            }
        }
        break;
    }
    return e;
}

bool read_card_band(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, std::vector<uint8_t> *mask, unsigned *mw)
{
    mask->clear();
    *mw = 0;
    if (!y || !p.found() || p.width < 100 || p.left < 0 || p.left + p.width > (int)w)
        return false;
    const float s = p.width / 522.0f;
    /* the sides, inside the rounded corners (their radius about 24 px at 522) */
    const int xl = p.left + (int)std::lround(34 * s), xr = p.left + p.width - 1 - (int)std::lround(34 * s);
    auto at = [&](int x, int yy) -> int { return y[(size_t)yy * w + x]; };
    auto side = [&](int yy) -> int {   /* the mean of 5 px on each side, -1 when the two differ by more than 10 */
        int a = 0, b = 0;
        for (int k = 0; k < 5; k++) a += at(xl + k, yy), b += at(xr - k, yy);
        a /= 5, b /= 5;
        return std::abs(a - b) <= 10 ? (a + b) / 2 : -1;
    };
    /* down the black body from row 30 (the top band locate_card found) */
    int yy = p.top + (int)std::lround(30 * s);
    const int body_min = (int)std::lround(60 * s);
    int body = 0;
    for (; yy < (int)h; yy++, body++) {
        const int v = side(yy);
        if (v < 0 || v > 30) break;
    }
    if (body < body_min || yy >= (int)h)
        return false;
    /* the band: past an edge of at most 3 rows, its grey steady */
    int start = -1, bg = -1;
    for (int k = 0; k < 4 && yy + k < (int)h; k++) {
        const int v = side(yy + k);
        if (v >= 31 && v <= 110) { start = yy + k; bg = v; break; }
    }
    if (start < 0)
        return false;
    int end = start;
    while (end < (int)h) {
        const int v = side(end);
        if (v < 0 || std::abs(v - bg) > 10) break;
        end++;
    }
    const int bh = end - start, lo = (int)std::lround(24 * s), hi = (int)std::lround(130 * s);
    if (bh < lo || bh > hi)
        return false;
    /* its ink: brighter than the band by more than 30 */
    const int x0 = p.left + (int)std::lround(8 * s), x1 = p.left + p.width - (int)std::lround(8 * s);
    const int bw = x1 - x0;
    std::vector<uint8_t> ink((size_t)bw * bh, 0);
    int l = bw, r = -1, t = bh, b = -1;
    size_t n = 0;
    for (int j = 0; j < bh; j++)
        for (int i = 0; i < bw; i++) {
            const int d = at(x0 + i, start + j) - bg - 30;
            if (d <= 0) continue;
            const int v = std::min(255, d * 255 / std::max(40, 220 - bg));
            ink[(size_t)j * bw + i] = (uint8_t)v;
            if (v > 60) { n++; l = std::min(l, i); r = std::max(r, i); t = std::min(t, j); b = std::max(b, j); }
        }
    if (r < 0 || n < (size_t)(bw * bh) / 400 || b - t + 1 < (int)std::lround(8 * s))
        return false;
    /* trimmed to the ink with 2 px round it, kLaneH high (the band's own height scaled), at most kLaneMaxW wide */
    l = std::max(0, l - 2), r = std::min(bw - 1, r + 2);
    const float k = (float)kLaneH / bh;
    unsigned ow = (unsigned)std::lround((r - l + 1) * k);
    float kx = k;
    if (ow > kLaneMaxW) ow = kLaneMaxW, kx = (float)ow / (r - l + 1);
    if (!ow) return false;
    mask->assign((size_t)ow * kLaneH, 0);
    for (unsigned oy = 0; oy < kLaneH; oy++)
        for (unsigned ox = 0; ox < ow; ox++) {
            /* a box filter over the source pixels this one covers */
            const int sy0 = (int)(oy / k), sy1 = std::max(sy0 + 1, (int)((oy + 1) / k));
            const int sx0 = l + (int)(ox / kx), sx1 = std::max(sx0 + 1, l + (int)((ox + 1) / kx));
            unsigned sum = 0, cnt = 0;
            for (int j = sy0; j < sy1 && j < bh; j++)
                for (int i = sx0; i < sx1 && i <= r; i++) sum += ink[(size_t)j * bw + i], cnt++;
            (*mask)[(size_t)oy * ow + ox] = cnt ? (uint8_t)(sum / cnt) : 0;
        }
    *mw = ow;
    return true;
}

bool read_card_lanes(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, const Templates *street, std::vector<uint8_t> *mask,
                     unsigned *mw, std::string *toward)
{
    mask->clear(), toward->clear();
    *mw = 0;
    if (!y || !p.found() || p.width < 100 || p.left < 0 || p.left + p.width > (int)w)
        return false;
    const float s = p.width / 522.0f;
    auto px = [&](float v) { return (int)std::lround(v * s); };
    const int xl = p.left + px(12), xr = p.left + p.width - 1 - px(12);   /* left of the text, which starts 24 px in or more */
    auto dark = [&](int row) {   /* the card's black at both its sides */
        int a = 0, b = 0;
        for (int k = 0; k < 5; k++) a += y[(size_t)row * w + xl + k], b += y[(size_t)row * w + xr - k];
        return a <= 5 * 34 && b <= 5 * 34;
    };
    /* down the card: its panels, a thin line across it between them */
    struct Panel { int a, b; };
    std::vector<Panel> panels;
    const int last = std::min((int)h, p.top + px(480));
    for (int row = std::max(0, p.top + px(30)); row < last;) {
        int e = row;
        while (e < last && dark(e)) e++;
        if (e > row) panels.push_back(Panel{row, e});
        int k = e;
        while (k < last && k - e <= std::max(4, px(5)) && !dark(k)) k++;
        if (k >= last || k - e > std::max(4, px(5)) || panels.size() >= 3) break;
        /* a line: lit from side to side */
        int lit = 0;
        const int x0 = p.left + px(20), x1 = p.left + p.width - px(20);
        for (int x = x0; x < x1; x++) {
            int v = 0;
            for (int j = e; j < k; j++) v = std::max(v, (int)y[(size_t)j * w + x]);
            lit += v > 34;
        }
        if (lit * 10 < (x1 - x0) * 8) break;
        row = k;
    }
    const unsigned x0 = (unsigned)(p.left + px(8)), x1 = (unsigned)(p.left + p.width - px(8));
    std::vector<LaneShape> lanes;
    unsigned la = 0, lb = 0;
    int lbg = 0;
    size_t lane_panel = panels.size();
    for (size_t i = 0; i < panels.size() && !lb; i++) {
        /* past the arrow and the distance */
        const int from = std::max(panels[i].a, i ? 0 : p.top + px(92));
        if (from >= panels[i].b) continue;
        const int bg = y[(size_t)from * w + xl];
        auto lit = [&](int row) {
            for (unsigned x = x0; x < x1; x++)
                if ((int)y[(size_t)row * w + x] - bg > 50) return true;
            return false;
        };
        for (int row = from; row < panels[i].b && !lb;) {
            if (!lit(row)) { row++; continue; }
            int e = row;
            while (e < panels[i].b && lit(e)) e++;
            if (lane_row(y, w, (unsigned)row, (unsigned)e, x0, x1, bg, s, &lanes)) la = (unsigned)row, lb = (unsigned)e, lbg = bg, lane_panel = i;
            row = e;
        }
    }
    if (lb) {
        int top = 0;
        for (const LaneShape &a : lanes) top = std::max(top, a.peak);
        const unsigned l = lanes.front().l, r = lanes.back().r, bh = lb - la;
        std::vector<float> gain(r - l, 0);
        for (const LaneShape &a : lanes) {
            const float to = a.tall && a.peak * 100 >= top * 95 ? 255.0f : 105.0f;   /* a lane to take, or not (and the marks) */
            for (unsigned x = a.l; x < a.r; x++) gain[x - l] = to / a.peak;
        }
        const float k = (float)kLaneH / bh;
        unsigned ow = std::max(1u, (unsigned)std::lround((r - l) * k));
        float kx = k;
        if (ow > kLaneMaxW) ow = kLaneMaxW, kx = (float)ow / (r - l);
        mask->assign((size_t)ow * kLaneH, 0);
        for (unsigned oy = 0; oy < kLaneH; oy++)
            for (unsigned ox = 0; ox < ow; ox++) {
                const unsigned sy0 = (unsigned)(oy / k), sy1 = std::min(bh, std::max(sy0 + 1, (unsigned)((oy + 1) / k)));
                const unsigned sx0 = (unsigned)(ox / kx), sx1 = std::min(r - l, std::max(sx0 + 1, (unsigned)((ox + 1) / kx)));
                float sum = 0;
                unsigned n = 0;
                for (unsigned j = sy0; j < sy1; j++)
                    for (unsigned x = sx0; x < sx1; x++, n++)
                        sum += std::min(255.0f, std::max(0, (int)y[(size_t)(la + j) * w + l + x] - lbg - 12) * gain[x]);
                (*mask)[(size_t)oy * ow + ox] = n ? (uint8_t)(sum / n) : 0;
            }
        *mw = ow;
    } else {
        read_card_band(y, w, h, p, mask, mw);
    }
    /* the last panel's words, right of its icon */
    const size_t t = panels.size() - 1;
    if (street && street->ref_h() && panels.size() >= 2 && t != lane_panel) {
        const int bg = y[(size_t)(panels[t].a + 2) * w + xl];
        const unsigned tx = (unsigned)(p.left + px(70)), te = (unsigned)(p.left + p.width - px(10));
        int a = -1, b = -1;
        for (int row = panels[t].a; row < panels[t].b; row++) {
            bool any = false;
            for (unsigned x = tx; x < te && !any; x++) any = (int)y[(size_t)row * w + x] - bg > 90;
            if (any) { if (a < 0) a = row; b = row + 1; }
        }
        if (a >= 0 && b - a >= px(12) && b - a <= px(50)) {
            Rect r;
            r.x = tx, r.w = te - tx, r.y = (unsigned)std::max(panels[t].a, a - px(9)), r.h = (unsigned)std::min(panels[t].b, b + px(9)) - r.y;
            Gray g;
            if (crop(y, w, h, r, &g)) *toward = Recogniser(street, Rect(), Rect()).read_words(g, kStreetMin);
        }
        /* Waze cuts it at its own width ("Jaya /..."): ours ends in the ellipsis alone */
        const std::string dots = "\u2026";
        bool cut = false;
        for (bool more = true; more && !toward->empty();) {
            more = false;
            if (toward->size() >= dots.size() && toward->compare(toward->size() - dots.size(), dots.size(), dots) == 0)
                toward->resize(toward->size() - dots.size()), cut = more = true;
            else if (std::strchr(" ./", toward->back())) cut = cut || toward->back() == '/', toward->pop_back(), more = true;
        }
        if (cut && !toward->empty()) *toward += " " + dots;
    }
    return *mw > 0 || !toward->empty();
}

}  // namespace woc
