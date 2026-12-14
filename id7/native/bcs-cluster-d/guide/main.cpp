// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/*
 * bcs-cluster-guide: the navigation's next manoeuvre and arrival time, for BCS CLUSTER's turn card on the HUD and on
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
 *    "guiding":1,"provider":1,"w":360,"h":56,"rgba":"<base64 w*h*4>","compact":"<base64 w*34*4>"}
 * kind "none" (and no pixels) while there is no manoeuvre. 0644, the folder 0755: bcs-cluster-d (another user) reads it.
 *
 *   bcs-cluster-guide [--out /run/bcs-cluster-guide] [--fonts <dir>] [--log <file>]
 *   bcs-cluster-guide --example <dir> [kind distance road arrival remaining]
 *       writes one card.json for that manoeuvre into <dir> and exits (no SOME/IP): BCS CLUSTER's "Show example",
 *       and the tests
 */
#include <errno.h>
#include <poll.h>
#include <signal.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#include <string>
#include <vector>

#include "card_pack.h"
#include "guidance_link.h"
#include "log.h"
#include "turn_card.h"

namespace {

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

std::string b64(const std::vector<uint8_t> &in)
{
    static const char t[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string o;
    o.reserve((in.size() + 2) / 3 * 4);
    size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        const uint32_t v = (uint32_t)in[i] << 16 | (uint32_t)in[i + 1] << 8 | in[i + 2];
        o += t[v >> 18]; o += t[(v >> 12) & 63]; o += t[(v >> 6) & 63]; o += t[v & 63];
    }
    if (i < in.size()) {
        const uint32_t v = (uint32_t)in[i] << 16 | (i + 1 < in.size() ? (uint32_t)in[i + 1] << 8 : 0);
        o += t[v >> 18]; o += t[(v >> 12) & 63];
        o += i + 1 < in.size() ? t[(v >> 6) & 63] : '=';
        o += '=';
    }
    return o;
}

std::string esc(const std::string &s)
{
    std::string o;
    for (unsigned char c : s) {
        if (c == '"' || c == '\\') { o += '\\'; o += (char)c; }
        else if (c < 0x20) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += (char)c;
    }
    return o;
}

bool maneuver_from(const std::string &name, woc::Maneuver::Kind *k)
{
    for (int i = woc::Maneuver::None; i <= woc::Maneuver::Other; i++)
        if (name == kind_name((woc::Maneuver::Kind)i)) { *k = (woc::Maneuver::Kind)i; return true; }
    return false;
}

bool write_card(const std::string &dir, uint64_t seq, const woc::Maneuver &m, int guiding, int provider)
{
    std::string j = "{\"seq\":" + std::to_string(seq) + ",\"kind\":\"" + kind_name(m.kind) + "\"";
    j += ",\"distance\":\"" + esc(m.distance) + "\",\"road\":\"" + esc(m.road) + "\"";
    j += ",\"arrival\":\"" + esc(m.arrival) + "\",\"remaining\":\"" + esc(m.remaining) + "\"";
    j += ",\"guiding\":" + std::to_string(guiding) + ",\"provider\":" + std::to_string(provider);
    if (m.kind != woc::Maneuver::None) {
        std::vector<uint8_t> full, compact;
        woc::render_turn_card(m, &full, false);
        woc::render_turn_card(m, &compact, true);
        j += ",\"w\":" + std::to_string(woc::kTurnCardW) + ",\"h\":" + std::to_string(woc::kTurnCardH);
        j += ",\"rgba\":\"" + b64(full) + "\",\"compact\":\"" + b64(compact) + "\"";
    }
    j += "}\n";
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
    std::string dir = "/run/bcs-cluster-guide", fonts, logfile;
    if (argc >= 3 && std::string(argv[1]) == "--example") {
        woc::Maneuver m;
        m.kind = woc::Maneuver::Left;
        if (argc >= 4 && !maneuver_from(argv[3], &m.kind)) { fprintf(stderr, "unknown kind %s\n", argv[3]); return 2; }
        if (m.kind == woc::Maneuver::Roundabout) m.exit_deg = 90;
        m.distance = argc >= 5 ? argv[4] : "200 m";
        m.road = argc >= 6 ? argv[5] : "Jalan Example";
        m.arrival = argc >= 7 ? argv[6] : "";
        m.remaining = argc >= 8 ? argv[7] : "";
        cld::log_name = "bcs-cluster-guide";
        woc::card_pack_dir("");
        mkdir(argv[2], 0755);
        return write_card(argv[2], 1, m, 1, 0) ? 0 : 1;
    }
    for (int i = 1; i < argc; i++) {
        const std::string a = argv[i];
        if (a == "--out" && i + 1 < argc) dir = argv[++i];
        else if (a == "--fonts" && i + 1 < argc) fonts = argv[++i];
        else if (a == "--log" && i + 1 < argc) logfile = argv[++i];
        else { fprintf(stderr, "usage: %s [--out DIR] [--fonts DIR] [--log FILE]\n", argv[0]); return 2; }
    }
    cld::log_name = "bcs-cluster-guide";
    if (!logfile.empty()) cld::log_to_file(logfile, 256 * 1024, "bcs-cluster-guide", BCS_GUIDE_VERSION);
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
    log_info("bcs-cluster-guide %s: reading the navigation's route box, writing %s/card.json", BCS_GUIDE_VERSION, dir.c_str());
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
    log_info("bcs-cluster-guide: stopped");
    return 0;
}
