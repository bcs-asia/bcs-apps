// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/*
 * bcs-nav-guide: the navigation's next manoeuvre and arrival time, for BCS NAV's turn card on the HUD and on
 * the full-size cluster map.
 *
 * It reads them the way the HMI and Robert Nisipeanu's waze-on-cluster do (its guidance_link.cpp, route_box.cpp,
 * arrival.h, compiled in from robertnisipeanu/idrive-apps at the commit the Makefile pins, GPL-3.0-or-later): the
 * BMW navigation's route box over SOME/IP (GuidanceEventList 0xFB1B), which carries CarPlay's and Android Auto's
 * guidance as the car shows it, Guidance 0xFB1A (guiding, provider, finalDestinationInfo) and KombiIF's clock. It
 * only reads: nothing is called, nothing offered. The card's pixels are waze-on-cluster's turn_card.cpp (BMW-style
 * arrows, Roboto, the CJK / Arabic / Hebrew / Thai packs in fonts/ beside the program).
 *
 * Runs as hmi_5000 (uid 5000's vsomeip policy allows these reads). Output: <dir>/card.json, replaced (rename) on
 * every change and at least every 5 s:
 *   {"seq":N,"kind":"left","distance":"200 m","road":"Jalan Ampang","arrival":"18:42","remaining":"12 min",
 *    "dist_left":"18 km","guiding":1,"provider":1,"w":360,"h":56,"rgba":"<base64 w*h*4>","compact":"<base64 w*34*4>",
 *    "eta_h":30,"eta":"<base64 w*30*4>"}   (bcs-nav-map's bcs_card_file.h)
 * kind "none" (and no pixels) while there is no manoeuvre. 0644, the folder 0755: bcs-nav-d (another user) reads it.
 *
 *   bcs-nav-guide [--out /run/bcs-nav-guide] [--fonts <dir>] [--log <file>]
 *   bcs-nav-guide --example <dir> [kind distance road arrival remaining dist_left]
 *       writes one card.json for that manoeuvre into <dir> and exits (no SOME/IP): BCS NAV's "Show example",
 *       and the tests
 */
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <string>
#include <vector>

#include "card_font.h"
#include "card_pack.h"
#include "guidance_link.h"
#include "log.h"
#include "turn_card.h"
#include "bcs_card_file.h"

namespace {

/* BCS NAV 1.8.0: a track's title (white) over its artist (grey), each cut to max_w pixels, kTurnCardW x kTurnCardH
 * RGBA, for the cluster's media page (1.8.2: the title bigger): names in scripts only the card's font packs have */
void title_picture(const std::string &title, const std::string &artist, int max_w, std::vector<uint8_t> *px)
{
    const int W = (int)woc::kTurnCardW, H = (int)woc::kTurnCardH;
    px->assign((size_t)W * H * 4, 0);
    const uint8_t col[2][3] = {{247, 245, 250}, {168, 168, 176}};
    max_w = max_w < 20 ? 20 : max_w > W ? W : max_w;
    for (int line = 0; line < 2; line++) {
        const float k = line ? 1.0f : 1.3f;   // the title bigger (only the road's face has every script)
        std::vector<uint8_t> a((size_t)W * H, 0);   // the line's own coverage, its base at 24
        for (const woc::CardRun &run : woc::card_line(woc::card_font_road(), line ? artist : title, (int)(max_w / k), nullptr)) {
            const woc::CardGlyph &g = *run.g;
            const int gx = (run.x16 + 8) / 16 + g.x, gy = 24 + run.dy + g.y;
            for (int y = 0; y < g.h; y++)
                for (int x = 0; x < g.w; x++) {
                    if (gx + x < 0 || gx + x >= W || gy + y < 0 || gy + y >= H) continue;
                    uint8_t &q = a[(size_t)(gy + y) * W + gx + x];
                    q = std::max(q, woc::card_glyph_px(*run.f, g, x, y));
                }
        }
        auto at = [&](int x, int y) { return x < 0 || y < 0 || x >= W || y >= H ? 0.0f : (float)a[(size_t)y * W + x]; };
        const int base = line ? 49 : 25, y0 = line ? 31 : 0, y1 = line ? H : 31;
        for (int y = y0; y < y1; y++)
            for (int x = 0; x < W; x++) {
                const float sx = (x + 0.5f) / k - 0.5f, sy = (y - base + 0.5f) / k + 24 - 0.5f;
                const int ix = (int)std::floor(sx), iy = (int)std::floor(sy);
                const float fx = sx - ix, fy = sy - iy;
                const float v = (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
                if (v < 1) continue;
                uint8_t *p = &(*px)[((size_t)y * W + x) * 4];
                p[0] = col[line][0]; p[1] = col[line][1]; p[2] = col[line][2]; p[3] = (uint8_t)(v + 0.5f);
            }
    }
}

volatile sig_atomic_t g_stop = 0;
void on_signal(int) { g_stop = 1; }

const char *kind_name(woc::Maneuver::Kind k)
{
    switch (k) {
    case woc::Maneuver::None: return "none";
    case woc::Maneuver::Straight: return "straight";
    case woc::Maneuver::SlightLeft: return "slight_left";
    case woc::Maneuver::Left: return "left";
    case woc::Maneuver::SharpLeft: return "sharp_left";
    case woc::Maneuver::SlightRight: return "slight_right";
    case woc::Maneuver::Right: return "right";
    case woc::Maneuver::SharpRight: return "sharp_right";
    case woc::Maneuver::UTurn: return "uturn";
    case woc::Maneuver::UTurnRight: return "uturn_right";
    case woc::Maneuver::KeepLeft: return "keep_left";
    case woc::Maneuver::KeepRight: return "keep_right";
    case woc::Maneuver::ExitLeft: return "exit_left";
    case woc::Maneuver::ExitRight: return "exit_right";
    case woc::Maneuver::Roundabout: return "roundabout";
    case woc::Maneuver::Arrive: return "arrive";
    case woc::Maneuver::ArriveLeft: return "arrive_left";
    case woc::Maneuver::ArriveRight: return "arrive_right";
    case woc::Maneuver::Other: return "other";
    }
    return "other";
}

bool maneuver_from(const std::string &name, woc::Maneuver::Kind *k)
{
    for (int i = woc::Maneuver::None; i <= woc::Maneuver::Other; i++)
        if (name == kind_name((woc::Maneuver::Kind)i)) { *k = (woc::Maneuver::Kind)i; return true; }
    return false;
}

bool write_card(const std::string &dir, uint64_t seq, const woc::Maneuver &m, int guiding, int provider)
{
    /* BCS NAV 1.0.2: the shared format (bcs-nav-map's bcs_card_file.h): the see-through card and the ETA strip */
    const std::string j = woc::bcs_card_json(m, (unsigned long long)seq, guiding, provider) + "\n";
    const std::string tmp = dir + "/.card.json.tmp", out = dir + "/card.json";
    FILE *f = fopen(tmp.c_str(), "w");
    if (!f) { log_warn("card: %s: %s", tmp.c_str(), strerror(errno)); return false; }
    const bool ok = fwrite(j.data(), 1, j.size(), f) == j.size();
    fchmod(fileno(f), 0644);
    if (fclose(f) != 0 || !ok || rename(tmp.c_str(), out.c_str()) != 0) {
        log_warn("card: %s: %s", out.c_str(), strerror(errno));
        unlink(tmp.c_str());
        return false;
    }
    return true;
}

}  // namespace

int main(int argc, char **argv)
{
    std::string dir = "/run/bcs-nav-guide", fonts, logfile;
    if (argc >= 3 && std::string(argv[1]) == "--example") {
        woc::Maneuver m;
        m.kind = woc::Maneuver::Left;
        if (argc >= 4 && !maneuver_from(argv[3], &m.kind)) { fprintf(stderr, "unknown kind %s\n", argv[3]); return 2; }
        if (m.kind == woc::Maneuver::Roundabout) m.exit_deg = 90;
        m.distance = argc >= 5 ? argv[4] : "200 m";
        m.road = argc >= 6 ? argv[5] : "Jalan Example";
        m.arrival = argc >= 7 ? argv[6] : "";
        m.remaining = argc >= 8 ? argv[7] : "";
        m.dist_left = argc >= 9 ? argv[8] : "";
        cld::log_name = "bcs-nav-guide";
        woc::card_pack_dir("");
        mkdir(argv[2], 0755);
        return write_card(argv[2], 1, m, 1, 0) ? 0 : 1;
    }
    if (argc == 6 && std::string(argv[1]) == "--title") {   // BCS NAV 1.8.0: --title FILE title artist width
        cld::log_name = "bcs-nav-guide";
        woc::card_pack_dir("");
        std::vector<uint8_t> px;
        title_picture(argv[3], argv[4], atoi(argv[5]), &px);
        const std::string tmp = std::string(argv[2]) + ".new";
        FILE *f = fopen(tmp.c_str(), "wb");
        if (!f) return 1;
        const bool ok = fwrite(px.data(), 1, px.size(), f) == px.size();
        return fclose(f) == 0 && ok && rename(tmp.c_str(), argv[2]) == 0 ? 0 : 1;
    }
    for (int i = 1; i < argc; i++) {
        const std::string a = argv[i];
        if (a == "--out" && i + 1 < argc) dir = argv[++i];
        else if (a == "--fonts" && i + 1 < argc) fonts = argv[++i];
        else if (a == "--log" && i + 1 < argc) logfile = argv[++i];
        else { fprintf(stderr, "usage: %s [--out DIR] [--fonts DIR] [--log FILE]\n", argv[0]); return 2; }
    }
    cld::log_name = "bcs-nav-guide";
    if (!logfile.empty()) cld::log_to_file(logfile, 256 * 1024, "bcs-nav-guide", BCS_GUIDE_VERSION);
    signal(SIGTERM, on_signal);
    signal(SIGINT, on_signal);
    signal(SIGPIPE, SIG_IGN);
    mkdir(dir.c_str(), 0755);
    woc::card_pack_dir(fonts);

    woc::GuidanceLink link;   // no hook socket: that one is waze-on-cluster's own
    std::string err;
    if (!link.start(&err)) {
        log_error("guidance: %s: no turn card (stays up so systemd does not restart it in a loop)", err.c_str());
        write_card(dir, 0, woc::Maneuver(), -1, -1);
        while (!g_stop) pause();
        return 0;
    }
    log_info("bcs-nav-guide %s: reading the navigation's route box, writing %s/card.json", BCS_GUIDE_VERSION, dir.c_str());
    uint64_t seq = 0;
    woc::Maneuver cur;
    int guiding = -2, provider = -2;
    int64_t written = 0;
    write_card(dir, ++seq, cur, link.guiding(), link.provider());
    while (!g_stop) {
        pollfd p{link.fd(), POLLIN, 0};
        poll(&p, 1, 250);
        woc::Maneuver next;
        bool changed = link.take(&next);
        if (changed) cur = next;
        const int g = link.guiding(), pv = link.provider();
        const int64_t now = cld::now_ms();
        if (changed || g != guiding || pv != provider || now - written >= 5000) {
            guiding = g;
            provider = pv;
            if (write_card(dir, ++seq, cur, g, pv)) written = now;
        }
    }
    link.stop();
    write_card(dir, ++seq, woc::Maneuver(), -1, -1);
    log_info("bcs-nav-guide: stopped");
    return 0;
}
