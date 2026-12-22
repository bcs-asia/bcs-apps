// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 JustAnotherPU
/* Host test of the map arrow reader (hud_maparrow.h).
 * - a real Waze cluster frame (night, a right turn just ahead, the chevron's
 *   white rim touching the arrow; test/data/waze-map-right.pgm, cropped)
 *   reads right, and mirrored reads left;
 * - the same frame with the arrow blanked, and a dark frame, read none;
 * - our own arrows (hud_draw.h) on a map-like frame, the stem towards the
 *   car: straight, slight, turn and sharp, both sides, read as drawn;
 * - the CarPlay card (test/data/carplay-card-30m.pgm, its street line
 *   painted over): right, and with HUD_FONT_TPL its 30 m and no street;
 *   with a road shield before the street (carplay-card-450m-shield.pgm, the
 *   shield's number painted over and the street cut to "Laan" from its own
 *   letters) 450 m, the shield skipped, Laan;
 * - a solid white box (a road shield) and white text strokes read none;
 * - the cost of one read on a full 1088x480 frame. */
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstdio>
#include <string>
#include <vector>

#include <sys/stat.h>
#include <unistd.h>

#include "../src/hud_draw.h"
#include "../src/hud_maparrow.h"

using namespace woc;

static int failures;

static void ok(const std::string &name, bool cond)
{
    std::printf("%-4s %s\n", cond ? "ok" : "FAIL", name.c_str());
    if (!cond) failures++;
}

static unsigned stat_mode(const std::string &p)
{
    struct stat st;
    return stat(p.c_str(), &st) == 0 ? st.st_mode : 0;
}

static const unsigned W = 1088, H = 480, CX = 544, CY = 360;

/* A dark map with grey roads and a grey route line up from the car. */
static Gray map_frame()
{
    Gray g(W, H, 44);
    for (unsigned y = 0; y < H; y++)
        for (unsigned x = 0; x < W; x++)
            if (x % 160 < 10 || y % 120 < 8) g.px[y * W + x] = 80;
    for (unsigned y = 200; y < H; y++)
        for (unsigned x = CX - 8; x < CX + 8; x++) g.px[y * W + x] = 172;
    return g;
}

/* a white line r px either side of a-b */
static void thick(Gray *g, float ax, float ay, float bx, float by, float r)
{
    const float len = std::hypot(bx - ax, by - ay);
    for (int y = (int)(std::min(ay, by) - r - 1); y <= (int)(std::max(ay, by) + r + 1); y++)
        for (int x = (int)(std::min(ax, bx) - r - 1); x <= (int)(std::max(ax, bx) + r + 1); x++) {
            if (x < 0 || y < 0 || x >= (int)g->w || y >= (int)g->h) continue;
            float t = len > 0 ? ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (len * len) : 0;
            t = std::max(0.f, std::min(1.f, t));
            if (std::hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))) <= r) g->px[y * g->w + x] = 255;
        }
}

static std::string read_label(const Gray &g, unsigned cx, unsigned cy, float *deg = nullptr)
{
    MapArrowConfig c;
    c.car_x = cx;
    c.car_y = cy;
    MapArrowReader r(c);
    const Reading out = r.read(g.px.data(), g.w, g.h);
    if (deg) *deg = r.angle();
    return out.maneuver;
}

int main()
{
    /* the car's frame */
    Gray real;
    if (!read_pgm("test/data/waze-map-right.pgm", &real)) {
        std::printf("FAIL cannot read test/data/waze-map-right.pgm\n");
        return 1;
    }
    /* the crop's origin in the 1088x480 frame was 344,180 */
    const unsigned rx = CX - 344, ry = CY - 180;
    float deg = 0;
    std::string l = read_label(real, rx, ry, &deg);
    ok("real frame: right (" + l + ", " + std::to_string((int)deg) + " deg)", l == "right");
    Gray mir = real;
    for (unsigned y = 0; y < mir.h; y++)
        for (unsigned x = 0; x < mir.w; x++) mir.px[y * mir.w + x] = real.px[y * real.w + real.w - 1 - x];
    l = read_label(mir, real.w - 1 - rx, ry, &deg);
    ok("real frame mirrored: left (" + l + ", " + std::to_string((int)deg) + " deg)", l == "left");
    Gray blank = real;
    for (unsigned y = 120; y < 175; y++)
        for (unsigned x = 160; x < 250; x++)
            if (blank.px[y * blank.w + x] >= 200) blank.px[y * blank.w + x] = 60;
    ok("real frame, arrow removed: none", read_label(blank, rx, ry).empty());
    ok("dark frame: none", read_label(Gray(W, H, 30), CX, CY).empty());

    /* the centre screen's CarPlay card (test/data/carplay-card-30m.pgm: the
     * screen's 580x220+120+0); glyph templates from HUD_FONT_TPL (made by
     * tools/hud_font_templates.py, Apple's font: not in the tree) */
    Gray card;
    if (!read_pgm("test/data/carplay-card-30m.pgm", &card)) {
        std::printf("FAIL cannot read test/data/carplay-card-30m.pgm\n");
        return 1;
    }
    {
        CardConfig cc;
        cc.icon.x -= 120;
        cc.dist.x -= 120;
        cc.plain.x -= 120;
        cc.street.x -= 120;
        Templates tpl, street;
        const char *dir = std::getenv("HUD_FONT_TPL");
        std::string log;
        if (dir) tpl.load_dir(dir, &log), street.load_dir(dir, &log, "str");
        CardReader cr(cc, &tpl, &street);
        const Reading r = cr.read(card.px.data(), card.w, card.h);
        ok("card: right (" + r.maneuver + ", " + std::to_string((int)cr.angle()) + " deg)", r.maneuver == "right");
        if (dir)
            ok("card: 30 m (" + r.distance + ", glyphs " + cr.text() + ")", r.distance == "30 m"),
            ok("card: the street line painted over: no street (" + r.street + ")", r.street.empty());
        else
            std::printf("skip card distance and street: HUD_FONT_TPL not set\n");
        Gray shield;   /* the car, 2026-11-08: a grey road shield before the name */
        if (dir && read_pgm("test/data/carplay-card-450m-shield.pgm", &shield)) {
            const Reading s = cr.read(shield.px.data(), shield.w, shield.h);
            ok("card: shield skipped, 450 m Laan (" + s.distance + ", " + s.street + ")",
               s.distance == "450 m" && s.street == "Laan");
        }
        ok("card without street templates: no street", CardReader(cc, &tpl).read(card.px.data(), card.w, card.h).street.empty());
        ok("card on the cluster map frame: none", CardReader(cc, &tpl).read(real.px.data(), real.w, real.h).maneuver.empty());
    }
    {   /* 1.8.6: Waze in Chinese: the units after the distance, the arrival box's line; never a wrong number */
        Templates dt, st;
        std::string lg;
        dt.load_dir("hud-templates", &lg);
        st.load_dir("hud-templates", &lg, "str");
        auto read = [](const Templates &t, const char *f) {
            Gray g;
            return read_pgm(std::string("test/data/zh-") + f + ".pgm", &g) ? Recogniser(&t, Rect(), Rect()).read_text(g) : std::string("no file");
        };
        const std::string a = read(dt, "450mi"), b = read(dt, "1.2gongli"), c = read(dt, "300gongchi"), e = read(st, "eta-min"), f = read(st, "eta-hour");
        ok("Chinese: " + a, parse_distance(a) == "450 m");
        ok("Chinese: " + b, parse_distance(b) == "1.2 km");
        ok("Chinese: " + c, parse_distance(c) == "300 m");
        ok("Chinese: " + e, parse_remaining(e) == "1 min" && parse_dist_left(e) == "110 m");
        ok("Chinese: " + f, parse_remaining(f) == "1 h 05" && parse_dist_left(f) == "24 km");
        ok("Chinese: a unit not read: no distance", parse_distance("700?\u91cc").empty() && parse_distance("700\u516c?").empty() && parse_distance("700\u91cc").empty());
    }
    {   /* BCS NAV 1.8.8: a road's sign, a dot and three lines, the card found up to 4 px off on either side */
        Templates dt, st;
        std::string lg;
        Gray g;
        dt.load_dir("hud-templates", &lg), st.load_dir("hud-templates", &lg, "str");
        ok("the card with a road's sign", read_pgm("test/data/waze-card-road-dot.pgm", &g));
        std::vector<uint8_t> scr(1920u * 720u, 150);
        for (unsigned y = 0; y < g.h; y++) std::copy_n(g.px.begin() + (long)(y * g.w), g.w, scr.begin() + (long)(y * 1920u + 1180u));
        const CardPlace at = locate_card(scr.data(), 1920, 720);
        ok("found", at.found());
        for (int off = -4; off <= 4; off += 2) {
            CardPlace p = at;
            p.left += off;
            const Reading r = CardReader(place_card(CardConfig(), p), &dt, &st).read(scr.data(), 1920, 720);
            ok("its road, " + std::to_string(off) + " px off: " + r.street, r.maneuver == "slight_left" && r.distance == "2.4 km" && r.street == "Lebuhraya DUKE, Ipoh / Klang / Sri Damansara");
        }
    }
    {   /* BCS NAV: the card found on either side of a 1920x720 screen (a light day map round it) */
        Templates tpl;
        const unsigned W = 1920, H = 720;
        for (int side = 0; side < 2; side++) {
            const unsigned at = side ? W - 120 - card.w - 40 : 120;   /* right-hand drive: by the dock on the right */
            std::vector<uint8_t> scr((size_t)W * H, 228);
            for (unsigned y = 0; y < card.h; y++)
                std::copy(card.px.begin() + (size_t)y * card.w, card.px.begin() + (size_t)(y + 1) * card.w, scr.begin() + (size_t)y * W + at);
            const CardPlace p = locate_card(scr.data(), W, H);
            const std::string name = side ? "right-hand drive" : "left-hand drive";
            ok(name + ": card found (x " + std::to_string(p.left) + ", " + std::to_string(p.width) + " wide)",
               p.found() && std::abs(p.left - (int)(at + 21)) <= 6 && std::abs(p.width - 522) <= 6);
            const Reading r = CardReader(place_card(CardConfig(), p), &tpl).read(scr.data(), W, H);
            ok(name + ": card reads right (" + r.maneuver + ")", r.maneuver == "right");
        }
        /* 1.8.2: the card pushed down by a menu, and a street in one to four lines (the road crops stacked under it) */
        {
            Templates street;
            std::string lg2;
            street.load_dir("hud-templates", &lg2, "str");
            const char *names[4] = {"jalan-industri", "kl-seremban", "lebuh-pantai", "kl-seremban"};
            const char *want[4] = {"Jalan Industri Batu Caves 1/3", "KL-Seremban Hwy", "Lebuh Pantai (E5)", "KL-Seremban Hwy"};
            for (int lines = 1; lines <= 4; lines++)
                for (int down : {0, 64, 130, 211}) {
                    std::vector<uint8_t> scr((size_t)W * H, 46);   /* the night map's grey */
                    if (down)   /* the menu: a lighter panel over the top */
                        for (int yy = 0; yy < down - 4; yy++) std::fill(scr.begin() + (size_t)yy * W + 100, scr.begin() + (size_t)yy * W + 1700, (yy / 9) % 2 ? 70 : 96);
                    const unsigned at = 1200, foot = 170 + 34 * (unsigned)lines;
                    for (unsigned yy = 13; yy < foot; yy++)
                        for (unsigned x = 0; x < 540; x++) {
                            const unsigned src = yy < 120 ? yy : 120;
                            scr[(size_t)(yy + down) * W + at + x] = yy < 120 ? card.px[(size_t)src * card.w + 16 + x] : 0;
                        }
                    std::string all;
                    for (int i = 0; i < lines; i++) {
                        Gray rd;
                        if (!read_pgm(std::string("test/data/road-") + names[i] + ".pgm", &rd)) return 1;
                        for (unsigned yy = 14; yy < 55; yy++)
                            for (unsigned x = 0; x < rd.w - 2; x++) {
                                uint8_t &q = scr[(size_t)(down + 124 + i * 34 + yy - 14) * W + at + 16 + x];
                                q = std::max(q, rd.px[(size_t)yy * rd.w + x]);
                            }
                        all += (i ? " " : "") + std::string(want[i]);
                    }
                    Reading got;
                    unsigned n = 0;
                    std::vector<CardPlace> places = locate_cards(scr.data(), W, H);
                    const CardPlace first = locate_card(scr.data(), W, H);
                    if (first.found()) places.insert(places.begin(), first);
                    for (const CardPlace &pl : places) {
                        CardReader rr(place_card(CardConfig(), pl), &tpl, &street);
                        got = rr.read(scr.data(), W, H), n = rr.lines();
                        if (!got.maneuver.empty()) break;
                    }
                    ok("card " + std::to_string(down) + " px down, " + std::to_string(lines) + " lines: " + got.maneuver + ", " + std::to_string(n) + ", " + got.street,
                       got.maneuver == "right" && n == (unsigned)lines && got.street == all);
                }
        }
        /* Waze's arrival box under the card, day and night (rendered in Inter: the plumbing, not SF Pro) */
        Templates st;
        std::string lg;
        st.load_dir("hud-templates", &lg, "str");
        for (const char *n : {"day", "night"}) {
            Gray eg;
            if (!read_pgm(std::string("test/data/waze-eta-") + n + ".pgm", &eg)) { ok(std::string("eta ") + n + ": read", false); continue; }
            const CardPlace ep = locate_card(eg.px.data(), eg.w, eg.h);
            const EtaReading e = read_eta(eg.px.data(), eg.w, eg.h, ep, &st);
            ok(std::string("eta ") + n + ": 11:25, 31 min (" + e.arrival + ", " + e.remaining + ")", e.arrival == "11:25" && e.remaining == "31 min");
            ok(std::string("eta ") + n + ": the distance left (" + e.dist_left + ")", e.dist_left == "24 km");
        }
        /* 1.8.19: the row under the card (lanes): a band of grey under the black body, copied; none without it */
        {
            const unsigned W = 1920, H = 720;
            std::vector<uint8_t> scr((size_t)W * H, 200);   /* a light map */
            const int L0 = 1200, CW = 522, top = 12;
            for (unsigned yy = top; yy < top + 300; yy++)
                for (int xx = L0; xx < L0 + CW; xx++) scr[(size_t)yy * W + xx] = yy < top + 220 ? 8 : 45;   /* body, then the band */
            for (unsigned yy = top + 240; yy < top + 280; yy++)   /* two lane arrows: one white, one grey */
                for (int xx = 0; xx < 12; xx++) { scr[(size_t)yy * W + L0 + 200 + xx] = 250; scr[(size_t)yy * W + L0 + 240 + xx] = 140; }
            CardPlace cp; cp.left = L0, cp.width = CW, cp.top = top - 12;
            std::vector<uint8_t> m; unsigned mw = 0;
            const bool got = read_card_band(scr.data(), W, H, cp, &m, &mw);
            unsigned bright = 0, grey = 0;
            for (uint8_t v : m) bright += v > 200, grey += v > 60 && v < 200;
            ok("lanes: the row under the card read (" + std::to_string(mw) + " wide)", got && mw > 10 && mw < 120 && m.size() == (size_t)mw * kLaneH && bright > 20 && grey > 20);
            for (unsigned yy = top + 220; yy < top + 300; yy++)
                for (int xx = L0; xx < L0 + CW; xx++) scr[(size_t)yy * W + xx] = (uint8_t)(150 + (xx * 7 + yy * 13) % 90);   /* the map right under it */
            ok("lanes: none under a card without that row", !read_card_band(scr.data(), W, H, cp, &m, &mw) && m.empty() && mw == 0);
            Gray dg;
            if (read_pgm("test/data/waze-card-road-dot.pgm", &dg)) {
                const CardPlace dp = locate_card(dg.px.data(), dg.w, dg.h);
                ok("lanes: none on the photo's card", !dp.found() || !read_card_band(dg.px.data(), dg.w, dg.h, dp, &m, &mw));
            }
        }
        /* 1.8.28: Waze's lanes and its last row, as photographed on the car (2026-12-22, straightened and scaled to the
         * screen's pixels: "Continue straight", five lanes, the line, "to Seremban / Petaling Jaya /..."), under the top of
         * a card as the screen sends it */
        {
            const unsigned W = 1920, H = 720;
            Gray ph;
            ok("lanes: the car's photo", read_pgm("test/data/waze-lanes-photo.pgm", &ph));
            for (int down : {0, 64}) {
                std::vector<uint8_t> scr((size_t)W * H, 90);
                for (unsigned yy = 13; yy < 120; yy++)
                    for (unsigned x = 0; x < 540; x++) scr[(size_t)(yy + down) * W + 1190 + x] = card.px[(size_t)yy * card.w + 12 + x];
                for (unsigned yy = 0; yy < ph.h; yy++)
                    for (unsigned x = 0; x < ph.w; x++) scr[(size_t)(120 + yy + down) * W + 1190 + x] = x >= 5 && x < 16 ? 12 : ph.px[(size_t)yy * ph.w + x];   /* (the photo's edge is 4 px off the card's) */
                CardPlace cp = locate_card(scr.data(), W, H);
                if (!cp.found()) for (const CardPlace &q : locate_cards(scr.data(), W, H)) { cp = q; break; }
                std::vector<uint8_t> m;
                unsigned mw = 0;
                std::string to;
                const bool got = read_card_lanes(scr.data(), W, H, cp, &st, &m, &mw, &to);
                ok("lanes: read off the photo, " + std::to_string(mw) + " wide; last row: " + to, got && mw > 150 && mw < 260 && m.size() == (size_t)mw * kLaneH);
                /* its shapes: five arrows and four marks, the three in the middle bright, the outer two dim */
                std::vector<int> tall;
                for (unsigned x = 0, on = 0, peak = 0, rows = 0; x <= mw; x++) {
                    unsigned p = 0, n = 0;
                    if (x < mw) for (unsigned yy = 0; yy < kLaneH; yy++) { const unsigned v = m[(size_t)yy * mw + x]; p = std::max(p, v), n += v > 30; }
                    if (p > 30) on = 1, peak = std::max(peak, p), rows = std::max(rows, n);
                    else if (on) { if (rows > 14) tall.push_back((int)peak); on = peak = rows = 0; }
                }
                std::string seen;
                for (int v : tall) seen += " " + std::to_string(v);
                ok("lanes: five, the middle three to take:" + seen, tall.size() == 5 && tall[0] < 140 && tall[1] > 200 && tall[2] > 200 && tall[3] > 200 && tall[4] < 140);
                CardReader rr(place_card(CardConfig(), cp), &tpl, &st);   /* (its name itself is cut off at the photo's top) */
                const Reading r = rr.read(scr.data(), W, H);
                ok("lanes: not taken for a line of the road's name: " + std::to_string(rr.lines()) + ", " + r.street, rr.lines() == 1 && r.street.find("\u2026") == std::string::npos);
                if (const char *d = std::getenv("LANES_OUT")) { FILE *f = std::fopen(d, "wb"); if (f) { std::fprintf(f, "P5\n%u %u\n255\n", mw, kLaneH); std::fwrite(m.data(), 1, m.size(), f); std::fclose(f); } }
            }
            /* the last row's words (the photo is too soft for the reader): written with the reader's own letters */
            {
                std::vector<uint8_t> scr((size_t)W * H, 90);
                for (unsigned yy = 13; yy < 300; yy++)
                    for (unsigned x = 0; x < 540; x++)
                        scr[(size_t)yy * W + 1190 + x] = yy < 120 ? card.px[(size_t)yy * card.w + 12 + x] : yy < 236 ? ph.px[(size_t)(yy - 120) * ph.w + x] : x < 9 || x > 530 ? 90 : yy == 236 ? 150 : 0;
                unsigned at = 1190 + 9 + 80;
                const std::string text = "to Seremban / Ipoh /...";
                for (char ch : text) {
                    if (ch == ' ') { at += 9; continue; }
                    char fn[64];
                    std::snprintf(fn, sizeof fn, "hud-templates/str-u%04x-1.pgm", (unsigned)ch);
                    Gray l;
                    if (!read_pgm(fn, &l)) return 1;
                    /* the template: an H, a gap, the letter */
                    std::vector<bool> on(l.w, false);
                    for (unsigned x = 0; x < l.w; x++) for (unsigned yy = 0; yy < l.h; yy++) if (l.px[(size_t)yy * l.w + x] > 40) on[x] = true;
                    unsigned x = 0, htop = l.h;
                    while (x < l.w && !on[x]) x++;
                    for (unsigned k = x; k < l.w && on[k]; k++) for (unsigned yy = 0; yy < l.h; yy++) if (l.px[(size_t)yy * l.w + k] > 128) htop = std::min(htop, yy);
                    while (x < l.w && on[x]) x++;
                    while (x < l.w && !on[x]) x++;
                    unsigned e = l.w;
                    while (e > x && !on[e - 1]) e--;
                    for (unsigned k = x; k < e; k++, at++)
                        for (unsigned yy = 0; yy < l.h; yy++) {
                            const int row = 255 + (int)yy - (int)htop;
                            if (row > 236 && row < 299) scr[(size_t)row * W + at] = std::max(scr[(size_t)row * W + at], l.px[(size_t)yy * l.w + k]);
                        }
                    at += 3;
                }
                std::vector<uint8_t> m;
                unsigned mw = 0;
                std::string to;
                const bool got = read_card_lanes(scr.data(), W, H, locate_card(scr.data(), W, H), &st, &m, &mw, &to);
                ok("lanes: and the exit's sign under the line: " + to, got && mw > 150 && to == "to Seremban / Ipoh \u2026");
            }
            /* the road's name in one to three lines is never lanes */
            for (const char *n : {"jalan-industri", "kl-seremban", "lebuh-pantai"}) {
                Gray rd;
                if (!read_pgm(std::string("test/data/road-") + n + ".pgm", &rd)) return 1;
                std::vector<uint8_t> scr((size_t)W * H, 90);
                for (unsigned yy = 13; yy < 200; yy++)
                    for (unsigned x = 0; x < 540; x++) scr[(size_t)yy * W + 1190 + x] = yy < 120 ? card.px[(size_t)yy * card.w + 12 + x] : 0;
                for (unsigned yy = 14; yy < 55; yy++)
                    for (unsigned x = 0; x < rd.w - 2; x++) scr[(size_t)(124 + yy - 14) * W + 1206 + x] = rd.px[(size_t)yy * rd.w + x];
                const CardPlace cp = locate_card(scr.data(), W, H);
                std::vector<uint8_t> m;
                unsigned mw = 0;
                std::string to;
                ok(std::string("lanes: none in ") + n, cp.found() && !read_card_lanes(scr.data(), W, H, cp, &st, &m, &mw, &to) && !mw && to.empty());
            }
        }
        ok("arrival: 11?25 arrival", parse_arrival("11?25 arrival") == "11:25");
        ok("arrival: 9.05 pm", parse_arrival("9.05 pm") == "21:05");
        ok("arrival: no time in a street", parse_arrival("Jalan SBC 7").empty());
        ok("remaining: 1 h 5 min", parse_remaining("1 h 5 min ? 80 km") == "1 h 05");
        ok("distance left", parse_dist_left("31min?24km") == "24 km" && parse_dist_left("1h5min.1,5km") == "1.5 km" && parse_dist_left("2 min . 300 m") == "300 m" && parse_dist_left("31min").empty());
        ok("remaining: 31 min", parse_remaining("31 min ? 24 km") == "31 min");
        /* 1.8.19: Waze from an hour on (the car, 2026-12-20: "2:38 hrs \u00b7 249 km" lost its time left and km) */
        ok("remaining: 2:38 hrs", parse_remaining("2:38 hrs ? 249 km") == "2 h 38" && parse_remaining("2?38hrs?249km") == "2 h 38" &&
                                      parse_remaining("2.38 hrs . 249 km") == "2 h 38" && parse_remaining("1:05 hr") == "1 h 05");
        ok("distance left: 2:38 hrs ? 249 km", parse_dist_left("2:38 hrs ? 249 km") == "249 km");
        /* BCS NAV: a roundabout icon (a ring 10 px thick, the entry from below, an exit arm): found, its exit's way */
        for (int want : {90, -90, 0, 45}) {
            const unsigned iw = 85, ih = 90;
            std::vector<uint8_t> fg((size_t)iw * ih, 0);
            const double cx = 42, cy = 45, rin = 12, rout = 21;
            for (unsigned y = 0; y < ih; y++)
                for (unsigned x = 0; x < iw; x++) {
                    const double dx = x - cx, dy = cy - y, d = std::sqrt(dx * dx + dy * dy);
                    if (d >= rin && d <= rout) fg[(size_t)y * iw + x] = 1;
                    if (std::fabs(dx) <= 5 && y > cy + rout - 2) fg[(size_t)y * iw + x] = 1;   /* the entry */
                    const double a = want * M_PI / 180.0, ux = std::sin(a), uy = std::cos(a);
                    const double along = dx * ux + dy * uy, across = std::fabs(-dx * uy + dy * ux);
                    if (along > rout - 2 && along < 40 && across <= 5) fg[(size_t)y * iw + x] = 1;   /* the exit */
                }
            int ed = 999;
            Rect hole;
            const bool f = find_roundabout(fg, iw, ih, &ed, &hole);
            ok("roundabout icon, exit " + std::to_string(want) + ": found, exit " + std::to_string(ed), f && std::abs(ed - want) <= 12);
        }
        {
            std::vector<uint8_t> arrow((size_t)85 * 90, 0);
            for (unsigned y = 10; y < 90; y++) for (unsigned x = 38; x < 48; x++) arrow[(size_t)y * 85 + x] = 1;
            int ed;
            Rect hole;
            ok("a plain arrow: no roundabout", !find_roundabout(arrow, 85, 90, &ed, &hole));
        }
        {   /* 1.8.5: Waze's destination, a map pin, was read as a roundabout (its middle as the ring's) */
            const unsigned iw = 85, ih = 90;
            typedef std::vector<uint8_t> Icon;
            /* a pin: head radius R, its point at tip x R under the middle; in it: 0 nothing, 1 a round hole, 2 a small
             * one, 3 an outline with a dot, 4 chequers */
            auto pin = [&](double cx, double cy, double R, double tip, int in) {
                Icon v((size_t)iw * ih, 0);
                const double th = std::acos(1 / tip), ny = std::cos(th), nx = std::sin(th);   /* the tangent's touch */
                auto inside = [&](double x, double y, double q) {
                    const double dx = std::fabs(x - cx), dy = y - cy;
                    if (std::hypot(dx, dy) <= q) return true;
                    return dy > q * ny && dy < q * tip && dx * nx + dy * ny <= q;
                };
                for (unsigned y = 0; y < ih; y++)
                    for (unsigned x = 0; x < iw; x++) {
                        const double d = std::hypot(x - cx, y - cy);
                        bool k = inside(x, y, R);
                        if (in == 1 && d < 0.5 * R) k = false;
                        if (in == 2 && d < 0.3 * R) k = false;
                        if (in == 3 && inside(x, y, 0.82 * R) && d > 0.3 * R) k = false;
                        if (in == 4 && d < 0.7 * R && ((int)((x + 200 - cx) / (R / 3)) + (int)((y + 200 - cy) / (R / 3))) % 2) k = false;
                        v[(size_t)y * iw + x] = k;
                    }
                return v;
            };
            int wrong = 0, n = 0;
            for (double R : {15.0, 20.0, 26.0, 30.0})
                for (double tip : {1.35, 1.5, 1.8, 2.0})
                    for (int in = 0; in < 5; in++) {
                        if (R * (1 + tip) > 86) continue;
                        n++;
                        const IconShape s = icon_shape(pin(42.3, R + 2.4, R, tip, in), iw, ih);
                        if (s != IconShape::Pin) wrong++, std::printf("  pin R %.0f tip %.2f in %d: %d\n", R, tip, in, (int)s);
                    }
            ok("map pins of " + std::to_string(n) + " shapes: the destination", n > 60 && !wrong);
            /* rings, thin and thick, a digit in some, the exit all the way round: never a pin */
            wrong = n = 0;
            for (double rin : {9.0, 12.0, 15.0})
                for (double th : {3.0, 5.0, 8.0})
                    for (int deg = -150; deg <= 150; deg += 15)
                        for (int digit = 0; digit < 2; digit++) {
                            Icon v((size_t)iw * ih, 0);
                            const double cx = 42, cy = 44, ro = rin + th, a = deg * M_PI / 180, half = std::max(2.0, th / 2), end = ro + 15;
                            for (unsigned y = 0; y < ih; y++)
                                for (unsigned x = 0; x < iw; x++) {
                                    const double dx = x - cx, dy = cy - y, d = std::hypot(dx, dy);
                                    const double al = dx * std::sin(a) + dy * std::cos(a), ac = std::fabs(-dx * std::cos(a) + dy * std::sin(a));
                                    v[(size_t)y * iw + x] = (d >= rin && d <= ro) || (std::fabs(dx) <= half && y > cy + ro - 2 && y < cy + ro + 20) ||
                                        (al > ro - 2 && al < end - 8 && ac <= half) || (al >= end - 10 && al <= end && ac <= (end - al) * 0.9) ||
                                        (digit && std::fabs(dx) <= 1.5 && std::fabs(dy) <= 4.5);
                                }
                            n++;
                            const IconShape s = icon_shape(v, iw, ih);
                            if (s != IconShape::Roundabout) wrong++, std::printf("  ring in %.0f thick %.0f exit %d digit %d: %d\n", rin, th, deg, digit, (int)s);
                        }
            ok("rings with an exit, " + std::to_string(n) + " of them: roundabouts", !wrong);
            /* 1.8.12: the exit's number as big as it fits in the ring's hole: still a roundabout */
            wrong = n = 0;
            for (double rin : {12.0, 16.0, 20.0})
                for (int deg = -120; deg <= 120; deg += 40)
                    for (int no = 1; no <= 9; no++) {
                        Gray v(iw, ih);
                        const double cx = 42, cy = 42, ro = rin + 6, ang = deg * M_PI / 180;
                        for (unsigned y = 0; y < ih; y++)
                            for (unsigned x = 0; x < iw; x++) {
                                const double dx = x - cx, dy = cy - y, dd = std::hypot(dx, dy);
                                const double al = dx * std::sin(ang) + dy * std::cos(ang), ac = std::fabs(-dx * std::cos(ang) + dy * std::sin(ang));
                                if ((dd >= rin && dd <= ro) || (std::fabs(dx) <= 3 && y > cy + ro - 2 && y < cy + ro + 18) || (al > ro - 2 && al < ro + 12 && ac <= 4)) v.px[(size_t)y * iw + x] = 255;
                            }
                        const std::string t = std::to_string(no);
                        const int px = (int)(1.25 * rin);
                        draw_text(&v, t, (int)(cx - text_width(t, px) / 2.0), (int)(cy - px / 2.0), px);
                        Icon k(v.px.size());
                        for (size_t i = 0; i < k.size(); i++) k[i] = v.px[i] > 100;
                        n++;
                        const IconShape s = icon_shape(k, iw, ih);
                        if (s != IconShape::Roundabout) wrong++, std::printf("  ring %.0f exit %d no %d: %d\n", rin, deg, no, (int)s);
                    }
            ok("rings with an exit's number, " + std::to_string(n) + " of them: roundabouts", !wrong);
            /* a chequered flag on its pole */
            Icon fl((size_t)iw * ih, 0);
            for (unsigned y = 0; y < ih; y++)
                for (unsigned x = 0; x < iw; x++) {
                    if (x >= 14 && x < 18 && y >= 8 && y < 84) fl[(size_t)y * iw + x] = 1;
                    if (x >= 18 && x < 74 && y >= 8 && y < 48) {
                        const bool rim = y < 10 || y >= 46 || x >= 72;
                        fl[(size_t)y * iw + x] = rim || ((x - 18) / 14 + (y - 8) / 10) % 2;
                    }
                }
            ok("a chequered flag: the destination", icon_shape(fl, iw, ih) == IconShape::Flag);
            /* 1.8.6: as on the car (photo 2026-12-19): a chequered disc, its rim white, a pin over its lower right */
            wrong = n = 0;
            for (double R : {24.0, 28.0, 32.0})
                for (double turn : {0.0, 0.2, -0.3}) {
                    Icon v((size_t)iw * ih, 0);
                    const double cx = 40, cy = 40, px = cx + 0.62 * R, py = cy + 0.5 * R, q = 0.34 * R;
                    const Icon p2 = pin(px, py, q, 1.7, 1);
                    for (unsigned y = 0; y < ih; y++)
                        for (unsigned x = 0; x < iw; x++) {
                            const double dx = x - cx, dy = y - cy, d = std::hypot(dx, dy), u = dx * std::cos(turn) + dy * std::sin(turn), w2 = dy * std::cos(turn) - dx * std::sin(turn);
                            bool k = d <= R && (d > 0.9 * R || ((int)std::floor(u / (0.5 * R) + 20) + (int)std::floor(w2 / (0.5 * R) + 20)) % 2);
                            if (std::hypot(x - px, y - py) < q) k = p2[(size_t)y * iw + x];
                            v[(size_t)y * iw + x] = k || p2[(size_t)y * iw + x];
                        }
                    n++;
                    const IconShape s = icon_shape(v, iw, ih);
                    if (s != IconShape::Flag && s != IconShape::Pin) wrong++, std::printf("  disc R %.0f turn %.1f: %d\n", R, turn, (int)s);
                }
            ok("chequered discs with a pin, " + std::to_string(n) + " of them: the destination", !wrong);
            /* 1.8.12: the same disc as the screen's smoothing leaves it: its dark squares run together at their corners, one
             * hole round the middle, and the pin stands out like a roundabout's exit ("9th exit, Home" on the car) */
            wrong = n = 0;
            for (double R : {20.0, 24.0, 28.0, 32.0})
                for (double cell : {0.4, 0.5, 0.67})
                    for (double turn : {0.0, 0.2, -0.3, 0.785})
                        for (double grow : {0.0, 1.0, 2.0})
                            for (double off : {0.0, 0.5}) {
                                Icon v((size_t)iw * ih, 0);
                                const double cx = 38, cy = 38, px = cx + 0.8 * R, py = cy + 0.5 * R, q = 0.36 * R, c = cell * R;
                                const Icon p2 = pin(px, py, q, 1.7, 1);
                                auto edge = [&](double t) { const double f = t - std::floor(t); return std::min(f, 1 - f) * c; };
                                for (unsigned y = 0; y < ih; y++)
                                    for (unsigned x = 0; x < iw; x++) {
                                        const double dx = x - cx, dy = y - cy, d = std::hypot(dx, dy);
                                        const double u = (dx * std::cos(turn) + dy * std::sin(turn)) / c + off, w2 = (dy * std::cos(turn) - dx * std::sin(turn)) / c + off;
                                        const bool light = ((int)std::floor(u + 20) + (int)std::floor(w2 + 20)) % 2 && std::min(edge(u), edge(w2)) >= grow;
                                        bool k = d <= R && (d > 0.9 * R || light);
                                        if (std::hypot(x - px, y - py) < q) k = p2[(size_t)y * iw + x];
                                        v[(size_t)y * iw + x] = k || p2[(size_t)y * iw + x];
                                    }
                                n++;
                                const IconShape s = icon_shape(v, iw, ih);
                                if (s != IconShape::Flag && s != IconShape::Pin) wrong++, std::printf("  smoothed disc R %.0f cell %.2f turn %.1f grow %.0f off %.1f: %d\n", R, cell, turn, grow, off, (int)s);
                            }
            ok("smoothed chequered discs with a pin, " + std::to_string(n) + " of them: the destination (" + std::to_string(wrong) + " not)", !wrong);
            /* 1.8.7: Waze's roundabout as on the car: three arcs with gaps, a number in the middle; none of the others is one */
            wrong = n = 0;
            for (double R : {18.0, 22.0, 28.0})
                for (double turn = 0; turn < 360; turn += 40)
                    for (int no = 1; no <= 5; no++) {
                        Gray v(iw, ih);
                        const double cx = 41, cy = 43;
                        for (unsigned y = 0; y < ih; y++)
                            for (unsigned x = 0; x < iw; x++) {
                                const double d = std::hypot(x - cx, y - cy), a = std::fmod(std::atan2(y - cy, x - cx) * 180 / M_PI + 720 + turn, 120.0);
                                if (d <= R && d >= 0.62 * R && a * M_PI / 180 * R > 2.5) v.px[(size_t)y * iw + x] = 255;
                            }
                        const std::string t = std::to_string(no);
                        const int px = (int)(0.78 * R);
                        draw_text(&v, t, (int)(cx - text_width(t, px) / 2.0), (int)(cy - px / 2.0), px);
                        Icon k(v.px.size());
                        for (size_t i = 0; i < k.size(); i++) k[i] = v.px[i] > 100;
                        Rect m;
                        n++;
                        if (!ring_of_arcs(k, iw, ih, &m) || !m.w || m.w > 1.1 * R) wrong++, std::printf("  arcs R %.0f turn %.0f no %d\n", R, turn, no);
                    }
            ok("Waze's ring of arcs, " + std::to_string(n) + " of them: roundabouts", !wrong);
            Rect none_m;
            ok("a pin, a flag: no ring of arcs", !ring_of_arcs(pin(42, 30, 26, 1.8, 1), iw, ih, &none_m) && !ring_of_arcs(pin(42, 30, 26, 1.8, 4), iw, ih, &none_m) && !ring_of_arcs(fl, iw, ih, &none_m));
            {   /* 1.8.12: as far off as the route's end: the destination */
                Reading q;
                q.roundabout = true, q.exit_deg = 40, q.exit_no = 9, q.distance = "150 m";
                const bool same = is_destination(q, "150 m") && is_destination(q, "160 m"), other = is_destination(q, "2.4 km") || is_destination(q, "");
                q.exit_deg = kExitUnknown;
                ok("a roundabout at the route's end: the destination; another, or Waze's own ring: not", same && !other && !is_destination(q, "150 m"));
            }
            /* the whole way: the pin on a real photographed card, beside its distance */
            Gray g;
            if (read_pgm("test/data/carplay-card-450m-shield.pgm", &g)) {
                const CardConfig cc = place_card(CardConfig(), locate_card(g.px.data(), g.w, g.h));
                for (int in : {0, 1, 4}) {
                    Gray c = g;
                    const Icon v = pin(42, 30, 26, 1.8, in);
                    for (unsigned y = 0; y < cc.icon.h; y++)
                        for (unsigned x = 0; x < cc.icon.w; x++)
                            c.px[(size_t)(cc.icon.y + y) * c.w + cc.icon.x + x] =
                                x < iw && y < ih && v[(size_t)y * iw + x] ? 235 : g.px[(size_t)cc.icon.y * g.w + cc.icon.x];
                    Templates t2;
                    std::string lg2;
                    t2.load_dir("hud-templates", &lg2);
                    CardReader rd(cc, &t2);
                    const Reading r = rd.read(c.px.data(), c.w, c.h);
                    ok("the card with a pin " + std::to_string(in) + ": " + r.maneuver + ", " + r.distance, r.maneuver == "arrive" && !r.roundabout && r.distance == "450 m");
                }
                /* 1.8.24: Waze's roundabout with its exit's number in the ring (the car, 2026-12-21: "1" in 550 m): the number,
                 * not the arm, is what our card shows */
                int rb_bad = 0, rb_n = 0, rb_num = 0;
                for (int deg : {-90, 0, 90})
                    for (int no : {1, 2, 3, 4}) {
                        Gray c = g;
                        Gray v(iw, ih);
                        const double cx = 42, cy = 42, rin = 16, ro = rin + 6, ang = deg * M_PI / 180;
                        for (unsigned y = 0; y < ih; y++)
                            for (unsigned x = 0; x < iw; x++) {
                                const double dx = x - cx, dy = cy - y, dd = std::hypot(dx, dy);
                                const double al = dx * std::sin(ang) + dy * std::cos(ang), ac = std::fabs(-dx * std::cos(ang) + dy * std::sin(ang));
                                if ((dd >= rin && dd <= ro) || (std::fabs(dx) <= 3 && y > cy + ro - 2 && y < cy + ro + 18) || (al > ro - 2 && al < ro + 12 && ac <= 4)) v.px[(size_t)y * iw + x] = 255;
                            }
                        const std::string t = std::to_string(no);
                        const int px = 20;
                        draw_text(&v, t, (int)(cx - text_width(t, px) / 2.0), (int)(cy - px / 2.0), px);
                        for (unsigned y = 0; y < cc.icon.h; y++)
                            for (unsigned x = 0; x < cc.icon.w; x++)
                                c.px[(size_t)(cc.icon.y + y) * c.w + cc.icon.x + x] =
                                    x < iw && y < ih && v.px[(size_t)y * iw + x] > 100 ? 235 : g.px[(size_t)cc.icon.y * g.w + cc.icon.x];
                        Templates t2;
                        std::string lg2;
                        t2.load_dir("hud-templates", &lg2);
                        CardReader rd(cc, &t2);
                        const Reading r = rd.read(c.px.data(), c.w, c.h);
                        if (!r.roundabout) continue;   /* a ring the reader does not take: not this test's */
                        rb_n++;
                        if (r.exit_no == no) rb_num++;
                        if (!r.exit_by_number || (r.exit_no > 0 && r.maneuver.compare(0, 11, "roundabout_") != 0))
                            rb_bad++, std::printf("  exit %d no %d: %s, by number %d\n", deg, no, r.maneuver.c_str(), (int)r.exit_by_number);
                    }
                ok("roundabouts whose number is read: shown by the number (" + std::to_string(rb_n) + " rings, " + std::to_string(rb_num) + " numbers read)", !rb_bad && rb_n > 0);
                /* (this test's digits are not Waze's font: the hud-templates read the car's; rb_num shows how many) */
            } else ok("the photographed card: read", false);
        }
        std::vector<uint8_t> map((size_t)W * H, 228);
        for (size_t i = 0; i < map.size(); i += 7) map[i] = 140;   /* Waze's day map, no card */
        ok("no card on the map: none found", !locate_card(map.data(), W, H).found());
        std::vector<uint8_t> night((size_t)W * H, 40);
        ok("maps: no card further down either", locate_cards(map.data(), W, H).empty() && locate_cards(night.data(), W, H).empty());
        ok("night map (navy, luma 40): none found", !locate_card(night.data(), W, H).found());
    }

    /* plain arrows like Waze's: a thick polyline from below, a triangle head,
     * at the turn angle (screen, right positive) */
    ok("card: a fork (50) is slight, a turn (83) is not; the map's 50 a turn",
       turn_label(50, 65) == "slight_right" && turn_label(-50, 65) == "slight_left" && turn_label(83, 65) == "right" &&
           turn_label(50) == "right");

    struct Case { const char *want; float deg; } cases[] = {
        {"straight", 0}, {"slight_left", -35}, {"slight_right", 35}, {"left", -90}, {"right", 90},
        {"sharp_left", -140}, {"sharp_right", 140}, {"uturn_left", -180}};
    for (const Case &c : cases) {
        Gray g = map_frame();
        const float bx = CX, by = 250, rad = c.deg * (float)M_PI / 180;
        const float dx = std::sin(rad), dy = -std::cos(rad);
        const float off = c.deg <= -179 ? -36 : 0;   /* a U-turn comes back beside the stem */
        thick(&g, bx, by + 90, bx, by, 7);
        const float ex = bx + off + dx * 70, ey = by + dy * 70;
        if (c.deg <= -179) {
            thick(&g, bx, by, bx + off, by, 7);
            thick(&g, bx + off, by, ex, ey, 7);
        } else {
            thick(&g, bx, by, ex, ey, 7);
        }
        /* the head: a triangle 30 long, 40 wide, past the end */
        for (float t = 0; t <= 30; t += 0.5f) {
            const float half = 20 * (1 - t / 30), hx = ex + dx * t, hy = ey + dy * t;
            thick(&g, hx - dy * half, hy + dx * half, hx + dy * half, hy - dx * half, 1);
        }
        l = read_label(g, CX, CY, &deg);
        ok(std::string("arrow ") + c.want + ": " + l + " (" + std::to_string((int)deg) + " deg)", l == c.want);
    }

    /* a road shield and text */
    Gray g = map_frame();
    for (unsigned y = 150; y < 190; y++)
        for (unsigned x = 500; x < 580; x++) g.px[y * W + x] = 250;
    draw_text(&g, "12345", 650, 250, 30);   /* coverage straight into luma: white strokes */
    ok("shield and text: none", read_label(g, CX, CY).empty());

    {   /* the route line: chroma within the bounds, every 4th sample */
        const unsigned aw = 64, ah = 32;
        std::vector<uint8_t> a(aw * ah * 3 / 2, 128);
        for (unsigned i = 0; i < aw * ah; i++) a[i] = 160;
        RouteBounds b;
        ok("route: unset bounds: -1", route_state(a.data(), aw, ah, b) == -1);
        ok("route: bounds parse", parse_route_uv("150,200,60,100", &b) && b.umin == 150 && b.vmax == 100 &&
                                      !parse_route_uv("150,200,60", &b) && !parse_route_uv("200,150,60,100", &b) &&
                                      !parse_route_uv("150,200,60,300", &b) && !parse_route_uv("1,2,3,4x", &b));
        b.ymin = 100;
        b.min_px = 3;
        ok("route: grey map: 0", route_state(a.data(), aw, ah, b) == 0);
        uint8_t *uv = a.data() + aw * ah;
        for (unsigned cx = 0; cx < 12; cx++) uv[4 * aw + cx] = 170, uv[4 * aw + aw / 2 + cx] = 80;   /* row 4: samples 0, 4, 8 */
        ok("route: three line samples: 1", route_pixels(a.data(), aw, ah, b) == 3 && route_state(a.data(), aw, ah, b) == 1);
        a[8 * aw + 0] = 50;   /* luma under the first one: too dark */
        ok("route: dark luma is not the line", route_pixels(a.data(), aw, ah, b) == 2);
        const std::string base = "/tmp/woc-map-dump-test";
        std::remove((base + ".yuv").c_str());
        std::remove((base + ".ppm").c_str());
        ok("map dump: written", write_map_dump(base, a.data(), aw, ah));
        ok("map dump: never over a file already there", !write_map_dump(base, a.data(), aw, ah));
        FILE *f = std::fopen((base + ".yuv").c_str(), "rb");
        std::vector<uint8_t> yuv(aw * ah * 3 / 2 + 1);
        const size_t n = f ? std::fread(yuv.data(), 1, yuv.size(), f) : 0;
        if (f) std::fclose(f);
        ok("map dump: I420, U then V planes", n == aw * ah * 3 / 2 && yuv[aw * ah + 4 * (aw / 2) + 4] == 170 &&
                                                  yuv[aw * ah * 5 / 4 + 4 * (aw / 2) + 4] == 80);
        f = std::fopen((base + ".ppm").c_str(), "rb");
        char hdr[32] = {0};
        const size_t m = f ? std::fread(hdr, 1, 13, f) : 0;
        if (f) std::fclose(f);
        ok("map dump: a PPM", m == 13 && std::string(hdr, 13) == "P6\n64 32\n255\n");
        std::remove((base + ".yuv").c_str());
        std::remove((base + ".ppm").c_str());

        char tmpl[] = "/tmp/woc-dumpdir-XXXXXX";
        const std::string d = mkdtemp(tmpl) ? tmpl : "";
        ok("dump folder: made, 0755", dump_dir_ok(d + "/dump") && (stat_mode(d + "/dump") & 07777) == 0755);
        chmod((d + "/dump").c_str(), 01777);
        ok("dump folder: an older 1777 one of ours made 0755", dump_dir_ok(d + "/dump") && (stat_mode(d + "/dump") & 07777) == 0755);
        ok("dump folder: a symlink refused", symlink((d + "/dump").c_str(), (d + "/link").c_str()) == 0 && !dump_dir_ok(d + "/link"));
        if (geteuid() != 0)
            ok("dump folder: another user's (root's) refused", !dump_dir_ok("/"));
        ok("dump file: not through a symlink", symlink((d + "/victim").c_str(), (d + "/dump/0001-banner.png").c_str()) == 0 &&
                                                  !write_png(d + "/dump/0001-banner.png", Gray(4, 4, 0)) && access((d + "/victim").c_str(), F_OK) != 0);
        ok("dump file: a .yuv not through a symlink", symlink((d + "/victim").c_str(), (d + "/dump/m.yuv").c_str()) == 0 &&
                                                         !write_map_dump(d + "/dump/m", a.data(), aw, ah, false) && access((d + "/victim").c_str(), F_OK) != 0);
        for (const char *f : {"/dump/0001-banner.png", "/dump/m.yuv", "/link", "/dump", ""})
            std::remove((d + f).c_str());
    }

    /* cost */
    Gray full = map_frame(), cov(W, H, 0);
    draw_maneuver(&cov, "right", CX - 70, 150, 140);
    for (size_t i = 0; i < full.px.size(); i++)
        if (cov.px[i] > 128) full.px[i] = 255;
    MapArrowConfig c;
    MapArrowReader r(c);
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < 20; i++) r.read(full.px.data(), W, H);
    const double ms =
        std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() / 20;
    std::printf("info one read of a %ux%u frame: %.2f ms\n", W, H, ms);

    std::printf("%s\n", failures ? "FAILED" : "all passed");
    return failures ? 1 : 0;
}
