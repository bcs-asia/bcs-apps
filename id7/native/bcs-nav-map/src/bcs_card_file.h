// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/* BCS NAV: the turn card file bcs-nav-d draws from (the HUD card, the full-size cluster's card and ETA strip):
 * card.json, the same in bcs-nav-map (/run/bcs-nav-map/card.json, the phone's own guidance first) and bcs-nav-guide
 * (/run/bcs-nav-guide/card.json, the route box only):
 *   {"seq":N,"kind":"left","distance":"200 m","road":"Jalan Ampang","arrival":"18:42","remaining":"12 min",
 *    "dist_left":"18 km","guiding":1,"provider":1,"w":360,"h":56,"rgba":"<base64>","compact":"<base64 w*34*4>",
 *    "eta_h":30,"eta":"<base64 w*30*4>","hud_h":56,"hud":"<base64 w*hud_h*4>"}   (hud: 1.7.0, render_hud_card;
 * h and hud_h: 56 to 160, higher for a road in several lines: 1.8.2; hud_eta_h: hud's last rows, the arrival line: 1.8.3)
 * kind "none" and no pixels while there is no manoeuvre. */
#ifndef BCS_CARD_FILE_H
#define BCS_CARD_FILE_H

#include <stdint.h>

#include <cstdio>
#include <string>
#include <vector>

#include "turn_card.h"

namespace woc {

inline const char *bcs_kind_name(Maneuver::Kind k)
{
    switch (k) {
    case Maneuver::None: return "none";
    case Maneuver::Straight: return "straight";
    case Maneuver::SlightLeft: return "slight_left";
    case Maneuver::Left: return "left";
    case Maneuver::SharpLeft: return "sharp_left";
    case Maneuver::SlightRight: return "slight_right";
    case Maneuver::Right: return "right";
    case Maneuver::SharpRight: return "sharp_right";
    case Maneuver::UTurn: return "uturn";
    case Maneuver::UTurnRight: return "uturn_right";
    case Maneuver::KeepLeft: return "keep_left";
    case Maneuver::KeepRight: return "keep_right";
    case Maneuver::ExitLeft: return "exit_left";
    case Maneuver::ExitRight: return "exit_right";
    case Maneuver::Roundabout: return "roundabout";
    case Maneuver::Arrive: return "arrive";
    case Maneuver::ArriveLeft: return "arrive_left";
    case Maneuver::ArriveRight: return "arrive_right";
    case Maneuver::Other: return "other";
    }
    return "other";
}

inline std::string bcs_b64(const std::vector<uint8_t> &in)
{
    static const char T[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string out;
    out.reserve((in.size() + 2) / 3 * 4);
    size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        const uint32_t v = (uint32_t)in[i] << 16 | (uint32_t)in[i + 1] << 8 | in[i + 2];
        out += T[v >> 18 & 63]; out += T[v >> 12 & 63]; out += T[v >> 6 & 63]; out += T[v & 63];
    }
    if (i + 1 == in.size()) {
        const uint32_t v = (uint32_t)in[i] << 16;
        out += T[v >> 18 & 63]; out += T[v >> 12 & 63]; out += "==";
    } else if (i + 2 == in.size()) {
        const uint32_t v = (uint32_t)in[i] << 16 | (uint32_t)in[i + 1] << 8;
        out += T[v >> 18 & 63]; out += T[v >> 12 & 63]; out += T[v >> 6 & 63]; out += '=';
    }
    return out;
}

inline std::string bcs_json_str(const std::string &s)
{
    std::string o = "\"";
    for (unsigned char c : s) {
        if (c == '"' || c == '\\') { o += '\\'; o += (char)c; }
        else if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); o += b; }
        else o += (char)c;
    }
    return o + "\"";
}

inline std::string bcs_card_json(const Maneuver &m, unsigned long long seq, int guiding, int provider)
{
    std::string j = "{\"seq\":" + std::to_string(seq) + ",\"kind\":\"" + bcs_kind_name(m.kind) + "\"";
    j += ",\"distance\":" + bcs_json_str(m.distance) + ",\"road\":" + bcs_json_str(m.road);
    j += ",\"arrival\":" + bcs_json_str(m.arrival) + ",\"remaining\":" + bcs_json_str(m.remaining);
    j += ",\"dist_left\":" + bcs_json_str(m.dist_left);
    j += ",\"toward\":" + bcs_json_str(m.toward);
    j += ",\"guiding\":" + std::to_string(guiding) + ",\"provider\":" + std::to_string(provider);
    if (m.kind != Maneuver::None) {
        std::vector<uint8_t> full, compact, eta, hud;
        unsigned h = kTurnCardH, hud_h = kTurnCardH, hud_eta = 0;   /* 1.8.2: as high as the road's lines need */
        render_turn_card(m, &full, false, &h);
        render_turn_card(m, &compact, true);
        render_eta_strip(m, &eta);
        render_hud_card(m, &hud, &hud_h, &hud_eta);
        j += ",\"w\":" + std::to_string(kTurnCardW) + ",\"h\":" + std::to_string(h) + ",\"hud_h\":" + std::to_string(hud_h);
        j += ",\"rgba\":\"" + bcs_b64(full) + "\",\"compact\":\"" + bcs_b64(compact) + "\"";
        j += ",\"eta_h\":" + std::to_string(kEtaH) + ",\"eta\":\"" + bcs_b64(eta) + "\",\"hud_eta_h\":" + std::to_string(hud_eta) + ",\"hud\":\"" + bcs_b64(hud) + "\"";
    }
    return j + "}";
}

}  // namespace woc

#endif
