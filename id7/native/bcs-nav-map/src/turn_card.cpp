// SPDX-License-Identifier: GPL-3.0-or-later
#include <algorithm>
#include "turn_card.h"

#include <cmath>
#include <cstring>

#include "card_font.h"
#include "heartbeat.h"

namespace woc {

namespace {

const float kPi = 3.14159265f;

struct Canvas {
    std::vector<uint8_t> *px;
    unsigned h;   /* rows: kTurnCardH, or kTurnCardCompactH */

    /* colour over what is there, at coverage a (0-1). */
    void blend(int x, int y, uint8_t r, uint8_t g, uint8_t b, float a)
    {
        if (x < 0 || y < 0 || x >= (int)kTurnCardW || y >= (int)h || a <= 0)
            return;
        if (a > 1)
            a = 1;
        uint8_t *p = &(*px)[((size_t)y * kTurnCardW + x) * 4];
        const float da = p[3] / 255.0f, oa = a + da * (1 - a);
        const uint8_t c[3] = {r, g, b};
        for (int i = 0; i < 3; i++)
            p[i] = (uint8_t)std::lround((c[i] * a + p[i] * da * (1 - a)) / oa);
        p[3] = (uint8_t)std::lround(oa * 255);
    }
};

struct Pt {
    float x, y;
};

float dist(Pt a, Pt b)
{
    return std::sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
}

float seg_dist(float px, float py, Pt a, Pt b)
{
    const float vx = b.x - a.x, vy = b.y - a.y, wx = px - a.x, wy = py - a.y;
    const float len2 = vx * vx + vy * vy;
    float t = len2 > 0 ? (wx * vx + wy * vy) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const float dx = px - (a.x + t * vx), dy = py - (a.y + t * vy);
    return std::sqrt(dx * dx + dy * dy);
}

/* Coverage of an edge at signed distance d inside (positive) it. */
float edge(float d)
{
    return d <= -0.5f ? 0 : d >= 0.5f ? 1 : d + 0.5f;
}

/* A compass bearing (degrees clockwise from up) as a unit vector, y down. */
Pt bearing(float deg)
{
    return {std::sin(deg * kPi / 180), -std::cos(deg * kPi / 180)};
}

/* An icon in a 48x48 square, as for traffic on the right: strokes (round
 * capped), arrow heads, arcs, rectangles and discs, each white (the way to
 * go) or grey (a road not taken). */
struct Icon {
    struct Stroke {
        std::vector<Pt> pts;
        float half;
        bool grey;
    };
    struct Head {
        Pt tip, a, b;
    };
    struct Arc {
        Pt c;
        float r, half;
        float from, to;   /* bearings: the arc covers from..to clockwise */
        bool grey;
    };
    struct Box {
        float x0, y0, x1, y1;
        bool grey;
    };
    struct Disc {
        Pt c;
        float r;
    };
    std::vector<Stroke> strokes;
    std::vector<Head> heads;
    std::vector<Arc> arcs;
    std::vector<Box> boxes;
    std::vector<Disc> discs;
};

const float kHalf = 3.7f;      /* half the shaft's width */
const float kHeadLen = 12.5f;  /* base to tip */
const float kHeadHalf = 9.5f;  /* half the head's base */

/* pts as one path, each corner rounded into a curve of radius r (at most
 * half of either side). */
std::vector<Pt> rounded(const std::vector<Pt> &p, float r)
{
    std::vector<Pt> out;
    if (p.empty())
        return out;
    out.push_back(p[0]);
    for (size_t i = 1; i + 1 < p.size(); i++) {
        const Pt a = p[i - 1], b = p[i], c = p[i + 1];
        const float l1 = dist(a, b), l2 = dist(b, c);
        if (l1 <= 0 || l2 <= 0)
            continue;
        const float r1 = r < l1 / 2 ? r : l1 / 2, r2 = r < l2 / 2 ? r : l2 / 2;
        const Pt s = {b.x - (b.x - a.x) / l1 * r1, b.y - (b.y - a.y) / l1 * r1};
        const Pt e = {b.x + (c.x - b.x) / l2 * r2, b.y + (c.y - b.y) / l2 * r2};
        for (int k = 0; k <= 10; k++) {
            const float t = k / 10.0f, u = 1 - t;
            out.push_back({u * u * s.x + 2 * u * t * b.x + t * t * e.x, u * u * s.y + 2 * u * t * b.y + t * t * e.y});
        }
    }
    out.push_back(p.back());
    return out;
}

/* A white shaft along pts (corners rounded by r) and a head past its end. */
void arrow(Icon *ic, const std::vector<Pt> &pts, float r)
{
    const std::vector<Pt> path = rounded(pts, r);
    ic->strokes.push_back({path, kHalf, false});
    const Pt b = path.back(), a = path[path.size() - 2];
    const float l = dist(a, b);
    const Pt u = {(b.x - a.x) / l, (b.y - a.y) / l};
    ic->heads.push_back({{b.x + u.x * kHeadLen, b.y + u.y * kHeadLen},
                         {b.x - u.y * kHeadHalf, b.y + u.x * kHeadHalf},
                         {b.x + u.y * kHeadHalf, b.y - u.x * kHeadHalf}});
}

/* The roundabout: the ring grey, the way round it white from its foot
 * anticlockwise to the exit, the exit's arm and head along bearing exit. */
void roundabout(Icon *ic, int exit_deg)
{
    const Pt c = {24, 25};
    const float r = 10, ring = 2.6f;
    if (exit_deg == 999 || exit_deg == -999) {   /* 1.8.7: the exit's number alone is known (the road line has it): the ring and the way in */
        /* 1.8.24: a ring wide enough for the exit's number inside it (draw_icon writes it: kExitRing) */
        const Pt cb = {24, 21};
        ic->arcs.push_back({cb, 15, ring + 0.4f, 0, 360, false});
        ic->strokes.push_back({{{24, 47}, {24, cb.y + 15}}, kHalf, false});
        return;
    }
    float e = (float)exit_deg;
    if (e > 180 || e <= -180)
        e = std::fmod(std::fmod(e + 180, 360.0f) + 360, 360.0f) - 180;
    /* the exit kept clear of the way in: the sharpest right at 140, back
     * (anticlockwise, all but round) down to the left of it */
    if (e > 140)
        e = e >= 165 ? -135 : 140;
    if (e < -135)
        e = -135;
    ic->arcs.push_back({c, r, ring, 0, 360, true});
    ic->strokes.push_back({{{24, 47}, {24, c.y + r}}, kHalf, false});
    /* anticlockwise from the foot (bearing 180) down to e */
    ic->arcs.push_back({c, r, ring, e, 180, false});
    const Pt u = bearing(e);
    const Pt s = {c.x + u.x * r, c.y + u.y * r}, b = {c.x + u.x * (r + 3), c.y + u.y * (r + 3)};
    ic->strokes.push_back({{s, b}, kHalf, false});
    ic->heads.push_back({{b.x + u.x * (kHeadLen - 2), b.y + u.y * (kHeadLen - 2)},
                         {b.x - u.y * (kHeadHalf - 1), b.y + u.x * (kHeadHalf - 1)},
                         {b.x + u.y * (kHeadHalf - 1), b.y - u.x * (kHeadHalf - 1)}});
}

/* BCS NAV: the road line, a roundabout's exit first ("2nd exit, Jalan Ipoh") */
std::string road_of(const Maneuver &m)
{
    if (m.kind != Maneuver::Roundabout || m.exit_no <= 0)
        return m.road;
    const int n = m.exit_no, t = n % 100;
    const char *suf = (t >= 11 && t <= 13) ? "th" : n % 10 == 1 ? "st" : n % 10 == 2 ? "nd" : n % 10 == 3 ? "rd" : "th";
    const std::string e = std::to_string(n) + suf + " exit";
    return m.road.empty() ? e : e + ", " + m.road;
}

/* The destination: a chequered flag on its pole, the pole at x. */
void flag(Icon *ic, float x)
{
    ic->strokes.push_back({{{x, 46}, {x, 6}}, 2.0f, false});
    const float x0 = x + 2, y0 = 6, cw = 5, ch = 5;
    for (int row = 0; row < 3; row++)
        for (int col = 0; col < 4; col++)
            ic->boxes.push_back({x0 + col * cw, y0 + row * ch, x0 + (col + 1) * cw, y0 + (row + 1) * ch,
                                 (row + col) % 2 == 1});
}

/* The icon of m as for traffic on the right, and whether it is drawn
 * mirrored (a left-hand kind: its right-hand one). */
Icon icon_of(const Maneuver &m, bool *mirror)
{
    Icon ic;
    *mirror = false;
    switch (m.kind) {
    case Maneuver::SlightLeft:
    case Maneuver::Left:
    case Maneuver::SharpLeft:
    case Maneuver::KeepLeft:
    case Maneuver::ExitLeft:
    case Maneuver::UTurnRight:
    case Maneuver::ArriveLeft:
        *mirror = true;
        break;
    default:
        break;
    }
    switch (m.kind) {
    case Maneuver::Straight: arrow(&ic, {{24, 47}, {24, 15}}, 0); break;
    case Maneuver::SlightLeft:
    case Maneuver::SlightRight: arrow(&ic, {{18, 47}, {18, 31}, {29, 20}}, 9); break;
    case Maneuver::Left:
    case Maneuver::Right: arrow(&ic, {{17, 47}, {17, 23}, {31, 23}}, 9); break;
    case Maneuver::SharpLeft:
    case Maneuver::SharpRight: arrow(&ic, {{14, 47}, {14, 13}, {30, 27}}, 10); break;
    /* back over the left; mirrored, over the right */
    case Maneuver::UTurn:
    case Maneuver::UTurnRight: arrow(&ic, {{32, 47}, {32, 12}, {15, 12}, {15, 27}}, 8); break;
    case Maneuver::KeepLeft:
    case Maneuver::KeepRight:
        ic.strokes.push_back({rounded({{20, 47}, {20, 33}, {14, 22}, {14, 4}}, 7), kHalf, true});
        arrow(&ic, {{20, 47}, {20, 33}, {30, 23}, {30, 15}}, 8);
        break;
    case Maneuver::ExitLeft:
    case Maneuver::ExitRight:
        ic.strokes.push_back({{{19, 47}, {19, 3}}, kHalf, true});
        arrow(&ic, {{19, 47}, {19, 30}, {29, 20}}, 9);
        break;
    case Maneuver::Roundabout:
        /* clockwise (traffic on the left): the anticlockwise one mirrored, its exit mirrored back */
        *mirror = m.clockwise;
        roundabout(&ic, m.clockwise ? -m.exit_deg : m.exit_deg);
        break;
    case Maneuver::Arrive: flag(&ic, 15); break;
    /* the flag at the road's side: mirrored, on the left */
    case Maneuver::ArriveLeft:
    case Maneuver::ArriveRight:
        ic.strokes.push_back({{{12, 47}, {12, 4}}, kHalf, true});
        flag(&ic, 24);
        break;
    case Maneuver::Other:
        /* no direction to tell: a dot in the middle, no stroke */
        ic.discs.push_back({{24, 24}, 7});
        break;
    case Maneuver::None: break;
    }
    return ic;
}

/* inside distance of p to a triangle (positive inside) */
float tri_in(float fx, float fy, const Pt t[3])
{
    /* the winding decides which side is in */
    const float area = (t[1].x - t[0].x) * (t[2].y - t[0].y) - (t[1].y - t[0].y) * (t[2].x - t[0].x);
    float in = 1e9f;
    for (int i = 0; i < 3; i++) {
        const Pt p = t[i], q = t[(i + 1) % 3];
        const float ex = q.x - p.x, ey = q.y - p.y, el = std::sqrt(ex * ex + ey * ey);
        float s = ((fx - p.x) * ey - (fy - p.y) * ex) / el;
        if (area > 0)
            s = -s;
        in = s < in ? s : in;
    }
    return in;
}

/* the arc's signed inside distance at (fx, fy), in the icon's units: the
 * ring's band within from..to, round capped at both ends */
float arc_in(float fx, float fy, const Icon::Arc &a)
{
    const float dx = fx - a.c.x, dy = fy - a.c.y;
    float b = std::atan2(dx, -dy) * 180 / kPi;   /* bearing of the pixel */
    float span = a.to - a.from;
    if (span >= 360)
        return a.half - std::fabs(std::sqrt(dx * dx + dy * dy) - a.r);
    while (b < a.from)
        b += 360;
    while (b >= a.from + 360)
        b -= 360;
    if (b <= a.from + span)
        return a.half - std::fabs(std::sqrt(dx * dx + dy * dy) - a.r);
    const Pt p0 = {a.c.x + bearing(a.from).x * a.r, a.c.y + bearing(a.from).y * a.r};
    const Pt p1 = {a.c.x + bearing(a.to).x * a.r, a.c.y + bearing(a.to).y * a.r};
    const float d0 = dist({fx, fy}, p0), d1 = dist({fx, fy}, p1);
    return a.half - (d0 < d1 ? d0 : d1);
}

/* BCS NAV 1.8.24: a roundabout's exit number in its ring, as Waze writes it: the distance font's bold digits scaled to
 * digit_h pixels, centred on (cx, cy), white. */
void draw_exit_number(Canvas *c, int n, float cx, float cy, float digit_h)
{
    const CardFont &f = card_font_distance();
    const std::string t = std::to_string(n);
    const CardGlyph *zero = card_glyph(f, '0');
    if (!zero || zero->h == 0 || digit_h < 4)
        return;
    const float k = digit_h / zero->h;   /* target pixels per glyph pixel */
    float total = 0;
    for (char ch : t) {
        const CardGlyph *g = card_glyph(f, (uint32_t)ch);
        if (!g) return;
        total += g->adv16 / 16.0f;
    }
    float pen = cx - total * k / 2;
    const float top = cy - digit_h / 2;
    for (char ch : t) {
        const CardGlyph &g = *card_glyph(f, (uint32_t)ch);
        /* the glyph's picture, its top at the digit's top (digits stand on the baseline, as tall as '0') */
        const float gx0 = pen + g.x * k, gy0 = top + (g.y - zero->y) * k;
        const int x0 = (int)std::floor(gx0), y0 = (int)std::floor(gy0);
        const int x1 = (int)std::ceil(gx0 + g.w * k), y1 = (int)std::ceil(gy0 + g.h * k);
        for (int y = y0; y < y1; y++)
            for (int x = x0; x < x1; x++) {
                /* the pixel's centre in the glyph, bilinear */
                const float sx = (x + 0.5f - gx0) / k - 0.5f, sy = (y + 0.5f - gy0) / k - 0.5f;
                const int ix = (int)std::floor(sx), iy = (int)std::floor(sy);
                const float fx = sx - ix, fy = sy - iy;
                const float v = (card_glyph_px(f, g, ix, iy) * (1 - fx) + card_glyph_px(f, g, ix + 1, iy) * fx) * (1 - fy) +
                                (card_glyph_px(f, g, ix, iy + 1) * (1 - fx) + card_glyph_px(f, g, ix + 1, iy + 1) * fx) * fy;
                c->blend(x, y, 255, 255, 255, v / 255.0f);
            }
        pen += g.adv16 / 16.0f * k;
    }
}

/* m's icon, drawn size x size pixels (48: the icon's own units) at ox, oy:
 * each pixel's centre taken back to the 48x48 drawing, and each edge's
 * distance to pixels again, so a smaller icon stays as smooth. */
void draw_icon(Canvas *c, const Maneuver &m, int ox, int oy, int size)
{
    bool mirror = false;
    const Icon ic = icon_of(m, &mirror);
    const float k = size / 48.0f;   /* pixels per unit of the drawing */
    for (int y = 0; y < size; y++) {
        for (int x = 0; x < size; x++) {
            /* the pixel's centre, in the right-hand drawing */
            const float ux = (x + 0.5f) / k, fy = (y + 0.5f) / k;
            const float fx = mirror ? 48 - ux : ux;
            float white = 0, grey = 0;
            for (const Icon::Stroke &s : ic.strokes) {
                float d = 1e9f;
                for (size_t i = 0; i + 1 < s.pts.size(); i++) {
                    const float sd = seg_dist(fx, fy, s.pts[i], s.pts[i + 1]);
                    d = sd < d ? sd : d;
                }
                const float cov = edge((s.half - d) * k);
                float &dst = s.grey ? grey : white;
                dst = cov > dst ? cov : dst;
            }
            for (const Icon::Head &h : ic.heads) {
                const Pt t[3] = {h.tip, h.a, h.b};
                const float cov = edge(tri_in(fx, fy, t) * k);
                white = cov > white ? cov : white;
            }
            for (const Icon::Arc &a : ic.arcs) {
                const float cov = edge(arc_in(fx, fy, a) * k);
                float &dst = a.grey ? grey : white;
                dst = cov > dst ? cov : dst;
            }
            for (const Icon::Box &b : ic.boxes) {
                float in = fx - b.x0;
                in = b.x1 - fx < in ? b.x1 - fx : in;
                in = fy - b.y0 < in ? fy - b.y0 : in;
                in = b.y1 - fy < in ? b.y1 - fy : in;
                const float cov = edge(in * k);
                float &dst = b.grey ? grey : white;
                dst = cov > dst ? cov : dst;
            }
            for (const Icon::Disc &d : ic.discs) {
                const float cov = edge((d.r - dist({fx, fy}, d.c)) * k);
                white = cov > white ? cov : white;
            }
            /* grey under white: a road not taken shows only where the way
             * to go does not */
            if (grey > 0)
                c->blend(ox + x, oy + y, 118, 126, 140, grey);
            if (white > 0)
                c->blend(ox + x, oy + y, 255, 255, 255, white);
        }
    }
    /* 1.8.24: the roundabout's exit number in its ring (roundabout(): the ring at (24, 21), 15 across its middle) */
    if (m.kind == Maneuver::Roundabout && m.exit_no > 0 && (m.exit_deg == 999 || m.exit_deg == -999)) {
        const float k = size / 48.0f;
        draw_exit_number(c, m.exit_no, ox + 24 * k, oy + 21 * k, (m.exit_no > 9 ? 13.0f : 15.0f) * k);
    }
}

/* runs with the pen at x, the baseline at y */
void draw_line(Canvas *c, const std::vector<CardRun> &runs, int x, int y, uint8_t r, uint8_t g, uint8_t b,
               float alpha = 1.0f)
{
    for (const CardRun &run : runs) {
        const CardGlyph &gl = *run.g;
        const int gx = x + (run.x16 + 8) / 16 + gl.x, gy = y + run.dy + gl.y;
        for (int py = 0; py < gl.h; py++)
            for (int px = 0; px < gl.w; px++) {
                const uint8_t a = card_glyph_px(*run.f, gl, px, py);
                if (a)
                    c->blend(gx + px, gy + py, r, g, b, a / 255.0f * alpha);
            }
    }
}

/* BCS NAV 1.0.2: text over a see-through plate gets a soft dark shadow, one px down and right, so it reads over a
 * bright map too */
void shadowed(Canvas *c, const std::vector<CardRun> &runs, int x, int y, uint8_t r, uint8_t g, uint8_t b)
{
    draw_line(c, runs, x + 1, y + 1, 0, 0, 0, 0.75f);
    draw_line(c, runs, x, y, r, g, b);
}

/* inside a rounded rect: positive distance from its edge */
float rdist(float fx, float fy, float x0, float y0, float x1, float y1, float r)
{
    const float cx = fx < x0 + r ? x0 + r : fx > x1 - r ? x1 - r : fx;
    const float cy = fy < y0 + r ? y0 + r : fy > y1 - r ? y1 - r : fy;
    return r - std::sqrt((fx - cx) * (fx - cx) + (fy - cy) * (fy - cy));
}

/* The see-through glass plate of BCS NAV 1.0.2: a dark tint that lets the map show through (about 40 %), a faint
 * light sheen at the top, a thin edge in the accent colour, brighter at the top, fading down. */
void glass(Canvas *c, int w, int h, float rad, const uint8_t *ac, float dark = 0.34f)
{
    for (int y = 0; y < h; y++) {
        const float g = (float)y / (h - 1);
        for (int x = 0; x < w; x++) {
            const float d = rdist(x + 0.5f, y + 0.5f, 0, 0, (float)w, (float)h, rad), cov = edge(d);
            if (cov <= 0)
                continue;
            c->blend(x, y, 6, 10, 18, cov * (dark + 0.10f * g));
            if (g < 0.45f)   /* the sheen */
                c->blend(x, y, 255, 255, 255, cov * 0.06f * (1 - g / 0.45f));
            const float ring = 1 - std::fabs(d - 0.8f) / 1.0f;
            if (ring > 0)
                c->blend(x, y, ac[0], ac[1], ac[2], ring * (0.85f - 0.5f * g));
        }
    }
}

}  // namespace

bool maneuver_kind(const std::string &name, Maneuver::Kind *out)
{
    static const struct {
        const char *name;
        Maneuver::Kind kind;
    } kinds[] = {{"none", Maneuver::None},
                 {"straight", Maneuver::Straight},
                 {"slight_left", Maneuver::SlightLeft},
                 {"left", Maneuver::Left},
                 {"sharp_left", Maneuver::SharpLeft},
                 {"slight_right", Maneuver::SlightRight},
                 {"right", Maneuver::Right},
                 {"sharp_right", Maneuver::SharpRight},
                 {"uturn", Maneuver::UTurn},
                 {"uturn_right", Maneuver::UTurnRight},
                 {"keep_left", Maneuver::KeepLeft},
                 {"keep_right", Maneuver::KeepRight},
                 {"exit_left", Maneuver::ExitLeft},
                 {"exit_right", Maneuver::ExitRight},
                 {"roundabout", Maneuver::Roundabout},
                 {"arrive", Maneuver::Arrive},
                 {"arrive_left", Maneuver::ArriveLeft},
                 {"arrive_right", Maneuver::ArriveRight},
                 {"other", Maneuver::Other}};
    for (const auto &k : kinds)
        if (name == k.name) {
            *out = k.kind;
            return true;
        }
    return false;
}

/* text in lines of at most max_w pixels, broken at spaces; the last of max_lines keeps all that is left (card_line cuts it) */
static std::vector<std::string> wrap(const CardFont &f, const std::string &text, int max_w, size_t max_lines)
{
    std::vector<std::string> out;
    std::string line;
    for (size_t i = 0; i < text.size();) {
        size_t e = text.find(' ', i);
        if (e == std::string::npos) e = text.size();
        const std::string word = text.substr(i, e - i), with = line.empty() ? word : line + " " + word;
        int w = 0;
        card_line(f, with, 100000, &w);
        if (w > max_w && !line.empty() && out.size() + 1 < max_lines) {
            out.push_back(line);
            line = word;
        } else {
            line = with;
        }
        i = e + 1;
    }
    if (!line.empty()) out.push_back(line);
    return out;
}

static bool lanes_ok(const Maneuver &m) { return m.lanes_w > 0 && m.lanes_w <= kHudW && m.lanes.size() == (size_t)m.lanes_w * kLaneRows; }
/* the lanes' mask in white, its top left at x, y */
static void draw_lanes(Canvas *c, const Maneuver &m, int x, int y)
{
    for (unsigned yy = 0; yy < kLaneRows; yy++)
        for (unsigned xx = 0; xx < m.lanes_w; xx++) {
            const uint8_t a = m.lanes[(size_t)yy * m.lanes_w + xx];
            if (a) c->blend(x + (int)xx, y + (int)yy, 255, 255, 255, a / 255.0f);
        }
}

void render_turn_card(const Maneuver &m, std::vector<uint8_t> *rgba, bool compact, unsigned *tall)
{
    if (tall) *tall = compact ? kTurnCardCompactH : kTurnCardH;
    const unsigned h = compact ? kTurnCardCompactH : kTurnCardH;
    rgba->assign((size_t)kTurnCardW * h * 4, 0);
    if (m.kind == Maneuver::None)
        return;
    Canvas c{rgba, h};
    /* BCS NAV: a dark glass plate with a neon edge in the turn's colour, which warms as the turn comes closer:
     * cyan far, teal within 500 m, amber within 300 m, red within 100 m (heartbeat.h's zones); the arrow on a tinted
     * tile; under the text a thin bar that fills over the last 500 m. */
    const int meters = distance_m(m.distance), zone = beat_zone(meters);
    static const uint8_t kAccent[4][3] = {{0, 200, 255}, {0, 228, 196}, {255, 172, 40}, {255, 62, 92}};
    const uint8_t *ac = kAccent[zone];
    const float rad = compact ? 10 : 13;
    auto rdist = [&](float fx, float fy, float x0, float y0, float x1, float y1, float r) {
        const float cx = fx < x0 + r ? x0 + r : fx > x1 - r ? x1 - r : fx;
        const float cy = fy < y0 + r ? y0 + r : fy > y1 - r ? y1 - r : fy;
        return r - std::sqrt((fx - cx) * (fx - cx) + (fy - cy) * (fy - cy));   /* inside: positive */
    };
    for (int y = 0; y < (int)h; y++) {
        const float g = (float)y / (h - 1);
        const uint8_t pr = (uint8_t)(14 - 8 * g), pg = (uint8_t)(20 - 11 * g), pb = (uint8_t)(34 - 18 * g);
        for (int x = 0; x < (int)kTurnCardW; x++) {
            const float d = rdist(x + 0.5f, y + 0.5f, 0, 0, (float)kTurnCardW, (float)h, rad);
            const float cov = edge(d);
            if (cov <= 0)
                continue;
            c.blend(x, y, pr, pg, pb, cov * 0.92f);
            if (d < 7)   /* the inner glow along the edge */
                c.blend(x, y, ac[0], ac[1], ac[2], cov * 0.20f * (1 - d / 7));
            const float ring = 1 - std::fabs(d - 1.0f) / 1.1f;   /* the neon line, 1 px in */
            if (ring > 0)
                c.blend(x, y, ac[0], ac[1], ac[2], ring * 0.95f);
        }
    }
    /* the arrow's tile */
    {
        const float x0 = compact ? 3 : 4, y0 = compact ? 3 : 4, x1 = compact ? 37 : 56, y1 = h - y0, r = compact ? 7 : 9;
        for (int y = (int)y0; y < (int)y1 + 1; y++)
            for (int x = (int)x0; x < (int)x1 + 1; x++) {
                const float d = rdist(x + 0.5f, y + 0.5f, x0, y0, x1, y1, r), cov = edge(d);
                if (cov <= 0)
                    continue;
                const float g = (y - y0) / (y1 - y0);
                c.blend(x, y, ac[0], ac[1], ac[2], cov * (0.30f - 0.14f * g));
                const float ring = 1 - std::fabs(d - 0.6f) / 0.9f;
                if (ring > 0)
                    c.blend(x, y, ac[0], ac[1], ac[2], ring * 0.55f);
            }
    }
    /* the bar over the last 500 m: the track from 1 km, the part filled from 500 m */
    auto progress = [&](int x0, int x1, int y) {
        if (meters < 0 || meters > 1000 || x1 <= x0)
            return;
        const float k = meters >= 500 ? 0 : (500 - meters) / 500.0f;
        const int fill = x0 + (int)std::lround((x1 - x0) * k);
        for (int x = x0; x < x1; x++)
            for (int yy = y; yy < y + 2; yy++)
                if (x < fill) c.blend(x, yy, ac[0], ac[1], ac[2], 1);
                else c.blend(x, yy, 44, 54, 74, 1);
        if (fill > x0)   /* a bright head on the filled part */
            for (int yy = y - 1; yy < y + 3; yy++)
                c.blend(fill - 1, yy, 255, 255, 255, 0.9f);
    };
    const uint8_t dr = zone >= 2 ? ac[0] : 255, dg = zone >= 2 ? ac[1] : 255, db = zone >= 2 ? ac[2] : 255;
    const CardFont &df = card_font_distance(), &rf = card_font_road();
    /* The arrival time's segment at the right end, after a thin divider:
     * the time in the distance's bold, the time left in grey (on the
     * second line; on the compact card after the time, where it fits). The
     * text left of the divider ends before it. No arrival time: no segment. */
    const int text_end = (int)kTurnCardW - 12, gap = 10;
    int arrival_w = 0, left_w = 0;
    const std::vector<CardRun> arrival = card_line(df, m.arrival, 100, &arrival_w);
    std::vector<CardRun> left = arrival.empty() ? std::vector<CardRun>() : card_line(rf, m.remaining, 100, &left_w);
    auto divider = [&](int x, int y0, int y1) {
        for (int y = y0; y < y1; y++)
            c.blend(x, y, 96, 102, 112, 1);
    };
    if (compact) {
        /* one line: the arrow smaller, then the distance in bold and the
         * road after it, on one baseline */
        draw_icon(&c, m, 6, 3, 28);
        const int tx = 44, base = 24;
        int dw = 0, rw = 0;
        card_line(df, m.distance, 999, &dw);
        card_line(rf, road_of(m), 999, &rw);
        /* the time left only where the distance and some of the road (60 px,
         * or the whole of a shorter one) still fit */
        int seg_x = text_end - arrival_w - (left.empty() ? 0 : 8 + left_w);
        if (!left.empty() && tx + dw + gap + (rw < 60 ? rw : 60) > seg_x - 2 * gap) {
            left.clear();
            seg_x = text_end - arrival_w;
        }
        const int room_end = arrival.empty() ? text_end : seg_x - 2 * gap;
        const std::vector<CardRun> dist = card_line(df, m.distance, room_end - tx, &dw);
        draw_line(&c, dist, tx, base, dr, dg, db);
        const int rx = dist.empty() ? tx : tx + dw + gap;
        if (arrival.empty() || room_end - rx >= 16) {   /* room for a letter and the ellipsis */
            const std::vector<CardRun> road = card_line(rf, road_of(m), room_end - rx, nullptr);
            draw_line(&c, road, rx, base, 200, 208, 220);
        }
        if (!arrival.empty()) {
            divider(seg_x - gap, 7, 28);
            draw_line(&c, arrival, seg_x, base, 255, 255, 255);
            if (!left.empty())
                draw_line(&c, left, text_end - left_w, base, 176, 182, 190);
        }
        progress(tx, arrival.empty() ? text_end : seg_x - 2 * gap, (int)h - 5);
        return;
    }
    /* BCS NAV 1.0.2: the top card is see-through glass (the map shows through it), its edge in the turn's colour;
     * the arrow bare (no tile), the distance big and bold, the road under it, and the bar over the last 500 m.
     * The arrival time is not on it: the ETA strip at the bottom has it (render_eta_strip). The glass and tile
     * drawn above for the old card are cleared first. */
    const int tx = 66, end_x = (int)kTurnCardW - 14, pitch = 21;
    /* 1.8.28: the lanes and the exit's sign under the road, as on the HUD; the road then in two lines at most */
    const bool has_lanes = tall && lanes_ok(m), has_to = tall && !m.toward.empty();
    const std::vector<std::string> roads = wrap(rf, road_of(m), end_x - tx, !tall ? 1 : has_lanes || has_to ? 2 : 4);
    const unsigned head = kTurnCardH + (roads.size() > 1 ? (unsigned)(roads.size() - 1) * pitch : 0);
    const unsigned to_top = head + (has_lanes ? kLaneRows + 6 : 0), th = to_top + (has_to ? pitch + 4 : 0);
    if (tall) *tall = th;
    rgba->assign((size_t)kTurnCardW * th * 4, 0);
    c = Canvas{rgba, th};
    glass(&c, (int)kTurnCardW, (int)th, 14, ac, 0.68f);   /* 1.8.8: darker, the map's own names showed through the text */
    draw_icon(&c, m, 8, ((int)head - 48) / 2, 48);
    const std::vector<CardRun> road = card_line(rf, roads.empty() ? "" : roads[0], end_x - tx, nullptr);
    const int base = road.empty() ? 37 : 27;
    const std::vector<CardRun> dist = card_line(df, m.distance, end_x - tx, nullptr);
    shadowed(&c, dist, tx, base, dr, dg, db);
    if (!road.empty())
        shadowed(&c, road, tx, 46, 214, 222, 234);
    for (size_t i = 1; i < roads.size(); i++)
        shadowed(&c, card_line(rf, roads[i], end_x - tx, nullptr), tx, 46 + (int)i * pitch, 214, 222, 234);
    if (has_lanes) draw_lanes(&c, m, ((int)kTurnCardW - (int)m.lanes_w) / 2, (int)head - 4);
    if (has_to) {
        int w = 0;
        const std::vector<CardRun> to = card_line(rf, m.toward, (int)kTurnCardW - 28, &w);
        shadowed(&c, to, ((int)kTurnCardW - w) / 2, (int)to_top + 11, 255, 255, 255);
    }
    progress(tx, end_x, (int)th - 6);
}

void render_eta_strip(const Maneuver &m, std::vector<uint8_t> *rgba)
{
    rgba->assign((size_t)kTurnCardW * kEtaH * 4, 0);
    if (m.kind == Maneuver::None || (m.arrival.empty() && m.remaining.empty() && m.dist_left.empty()))
        return;
    Canvas c{rgba, kEtaH};
    static const uint8_t kCyan[3] = {0, 200, 255};
    const CardFont &bf = card_font_distance(), &rf = card_font_road();
    /* "14:58 ETA | 27 min | 18 km": the time bold white, ETA in the accent, the rest light grey; each part only
     * when known, the divider between those shown; centred, the plate as wide as the text */
    struct Part { std::vector<CardRun> runs; int w; uint8_t r, g, b; int gap_after; };
    std::vector<Part> parts;
    auto add = [&](const CardFont &f, const std::string &t, uint8_t r, uint8_t g, uint8_t b, int gap) {
        Part p{card_line(f, t, 200, nullptr), 0, r, g, b, gap};
        card_line(f, t, 200, &p.w);
        if (!p.runs.empty())
            parts.push_back(p);
    };
    std::vector<int> divs;   /* a divider after these parts */
    if (!m.arrival.empty()) {
        add(bf, m.arrival, 255, 255, 255, 7);
        add(rf, "ETA", kCyan[0], kCyan[1], kCyan[2], 0);
    }
    auto sep = [&]() { if (!parts.empty()) divs.push_back((int)parts.size() - 1); };
    if (!m.remaining.empty()) { sep(); add(rf, m.remaining, 226, 232, 240, 0); }
    if (!m.dist_left.empty()) { sep(); add(rf, m.dist_left, 226, 232, 240, 0); }
    if (parts.empty())
        return;
    const int kDivGap = 13;
    int total = 0;
    for (size_t i = 0; i < parts.size(); i++) {
        total += parts[i].w + parts[i].gap_after;
        if (std::find(divs.begin(), divs.end(), (int)i) != divs.end())
            total += 2 * kDivGap + 1;
    }
    const int pad = 16, pw = std::min((int)kTurnCardW, total + 2 * pad), px0 = ((int)kTurnCardW - pw) / 2;
    /* the plate: the glass, only as wide as the text */
    for (int y = 0; y < (int)kEtaH; y++) {
        const float g = (float)y / (kEtaH - 1);
        for (int x = px0; x < px0 + pw; x++) {
            const float d = rdist(x + 0.5f, y + 0.5f, (float)px0, 0, (float)(px0 + pw), (float)kEtaH, kEtaH / 2.0f), cov = edge(d);
            if (cov <= 0)
                continue;
            c.blend(x, y, 6, 10, 18, cov * (0.34f + 0.10f * g));
            const float ring = 1 - std::fabs(d - 0.8f) / 1.0f;
            if (ring > 0)
                c.blend(x, y, kCyan[0], kCyan[1], kCyan[2], ring * (0.55f - 0.3f * g));
        }
    }
    int x = px0 + pad;
    const int base = 21;
    for (size_t i = 0; i < parts.size(); i++) {
        shadowed(&c, parts[i].runs, x, base, parts[i].r, parts[i].g, parts[i].b);
        x += parts[i].w + parts[i].gap_after;
        if (std::find(divs.begin(), divs.end(), (int)i) != divs.end()) {
            x += kDivGap;
            for (int y = 8; y < (int)kEtaH - 8; y++)
                c.blend(x, y, 150, 160, 176, 0.8f);
            x += 1 + kDivGap;
        }
    }
}

void render_hud_card(const Maneuver &m, std::vector<uint8_t> *rgba, unsigned *tall, unsigned *eta_h)
{
    const int pitch = 23, tx = 48, end_x = (int)kHudW, room = end_x - tx;
    const CardFont &df = card_font_distance(), &rf = card_font_road();
    const bool has_lanes = lanes_ok(m), has_to = !m.toward.empty();
    const std::vector<std::string> roads = wrap(rf, road_of(m), room, has_lanes || has_to ? 2 : 4);
    const bool eta = !(m.arrival.empty() && m.remaining.empty() && m.dist_left.empty());
    const unsigned lanes_top = kTurnCardH + (roads.size() > 1 ? (unsigned)(roads.size() - 1) * pitch : 0);
    const unsigned to_top = lanes_top + (has_lanes ? kLaneRows + 4 : 0);   /* 1.8.19: the lanes under the road */
    const unsigned turn = to_top + (has_to ? pitch : 0);   /* 1.8.28: the exit's sign under them */
    const unsigned foot = eta ? kHudEtaH : 0, th = turn + foot;
    if (tall) *tall = th;
    if (eta_h) *eta_h = foot;
    rgba->assign((size_t)kTurnCardW * th * 4, 0);
    if (m.kind == Maneuver::None)
        return;
    Canvas c{rgba, th};
    /* the distance: blue, amber within 300 m, red within 100 m */
    const int zone = beat_zone(distance_m(m.distance));
    /* BCS NAV 1.8.2: the cluster card's colours again: the arrow and the distance blue, amber, red; the time blue */
    static const uint8_t kAcc[3][3] = {{0, 200, 255}, {255, 172, 40}, {255, 70, 80}};
    const uint8_t *ac = kAcc[zone >= 2 ? zone - 1 : 0];
    /* 1.8.3: against the right end: the words as wide as the widest of them (at least 84, so the arrow stands still
     * while the metres count down), the arrow left of them */
    int dist_w = 0, words = 84;
    const std::vector<CardRun> dist = card_line(df, m.distance, room, &dist_w);
    words = std::max(words, dist_w);
    std::vector<std::vector<CardRun>> lines;
    for (const std::string &r : roads) {
        int w = 0;
        lines.push_back(card_line(rf, r, room, &w));
        words = std::max(words, w);
    }
    const int x0 = end_x - std::min(words, room);
    draw_icon(&c, m, x0 - tx, 4, 48);
    for (size_t i = 0; i < rgba->size(); i += 4)   /* only the arrow is drawn yet */
        for (int k = 0; k < 3; k++)
            (*rgba)[i + k] = (uint8_t)((*rgba)[i + k] * ac[k] / 255);
    /* the distance against the right end, or over the road's start */
    draw_line(&c, dist, lines.empty() ? end_x - dist_w : x0, lines.empty() ? 36 : 23, ac[0], ac[1], ac[2]);
    for (size_t i = 0; i < lines.size(); i++)
        draw_line(&c, lines[i], x0, 48 + (int)i * pitch, 255, 255, 255);
    /* 1.8.19: Waze's lanes (or "and then") as they show, white, against the right end */
    if (has_lanes) draw_lanes(&c, m, end_x - (int)m.lanes_w, (int)lanes_top + 2);
    if (has_to) {
        int w = 0;
        const std::vector<CardRun> to = card_line(rf, m.toward, end_x, &w);
        draw_line(&c, to, end_x - w, (int)to_top + 15, 255, 255, 255);
    }
    /* the arrival time, the time left and the distance left, as many as fit, at the foot */
    struct Part { std::vector<CardRun> runs; int w; bool first; };
    std::vector<Part> parts;
    const int dot = 15;
    int total = 0;
    for (const std::string *t : {&m.arrival, &m.remaining, &m.dist_left}) {
        int w = 0;
        std::vector<CardRun> runs = card_line(rf, *t, 400, &w);
        if (runs.empty())
            continue;
        const int add = w + (parts.empty() ? 0 : dot);
        if (total + add > end_x)
            break;
        total += add;
        parts.push_back(Part{runs, w, t == &m.arrival});
    }
    int x = end_x - total;
    const int base = (int)turn + 17;
    for (size_t i = 0; i < parts.size(); i++) {
        if (i) {   /* a small dot between */
            for (int yy = base - 8; yy < base - 5; yy++)
                for (int xx = x + dot / 2 - 1; xx < x + dot / 2 + 2; xx++)
                    c.blend(xx, yy, 170, 178, 190, 1);
            x += dot;
        }
        if (parts[i].first) draw_line(&c, parts[i].runs, x, base, kAcc[0][0], kAcc[0][1], kAcc[0][2]);
        else draw_line(&c, parts[i].runs, x, base, 216, 221, 229);
        x += parts[i].w;
    }
}

}  // namespace woc
