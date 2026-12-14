// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/* BCS NAV: the turn card's heartbeat. As the next turn comes closer, the card beats like a heart (lub-dub: a strong
 * swell, then a smaller one) so a glance catches it:
 *   entering 500 m: 2 beats, entering 300 m: 3 beats, entering 100 m: it beats every 0.9 s until the turn.
 * A new manoeuvre or a distance growing again (a reroute) starts over. Distances the navigation gives in ft / yd / mi
 * count in metres. scale(now) is the card's size factor (1: at rest), for its layer's sx / sy about its centre. */
#ifndef BCS_HEARTBEAT_H
#define BCS_HEARTBEAT_H

#include <stdint.h>

#include <cmath>
#include <string>

namespace woc {

/* "350 m", "1.2 km", "0,8 km", "500 ft", "0.3 mi", "200 yd" -> metres; -1 when not a distance. */
inline int distance_m(const std::string &s)
{
    size_t i = 0;
    while (i < s.size() && (s[i] == ' ' || s[i] == '\t'))
        i++;
    double v = 0, frac = 0, div = 1;
    bool any = false, dot = false;
    for (; i < s.size(); i++) {
        const char c = s[i];
        if (c >= '0' && c <= '9') {
            any = true;
            if (dot) { div *= 10; frac += (c - '0') / div; } else v = v * 10 + (c - '0');
        } else if ((c == '.' || c == ',') && !dot) dot = true;
        else break;
    }
    if (!any)
        return -1;
    v += frac;
    while (i < s.size() && s[i] == ' ')
        i++;
    std::string u;
    for (; i < s.size() && u.size() < 3; i++) {
        const char c = s[i];
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')) u += (char)(c | 0x20); else break;
    }
    double k = 1;
    if (u == "km") k = 1000;
    else if (u == "m") k = 1;
    else if (u == "mi") k = 1609.344;
    else if (u == "ft") k = 0.3048;
    else if (u == "yd") k = 0.9144;
    else return -1;
    return (int)std::lround(v * k);
}

/* 0 beyond 500 m (or not known), 1 within 500, 2 within 300, 3 within 100 */
inline int beat_zone(int m) { return m < 0 ? 0 : m <= 100 ? 3 : m <= 300 ? 2 : m <= 500 ? 1 : 0; }

class Heartbeat {
public:
    static const int kPeriodMs = 900;

    /* the card's manoeuvre now (its kind, its road and its distance); call it whenever it changes */
    void on(int kind, const std::string &road, const std::string &distance, int64_t now)
    {
        const int m = distance_m(distance), z = kind ? beat_zone(m) : 0;
        if (kind != kind_ || road != road_ || (m >= 0 && last_m_ >= 0 && m > last_m_ + 50)) {
            zone_ = 0;   // another turn, or a reroute: from the start
            beats_ = 0;
        }
        kind_ = kind;
        road_ = road;
        if (m >= 0)
            last_m_ = m;
        if (!kind) { beats_ = 0; zone_ = 0; return; }
        if (z > zone_) {
            zone_ = z;
            start_ = now;
            beats_ = z == 1 ? 2 : z == 2 ? 3 : -1;   // -1: until the turn
        }
    }

    bool beating(int64_t now) const { return beats_ != 0 && (beats_ < 0 || now - start_ < (int64_t)beats_ * kPeriodMs); }

    float scale(int64_t now) const
    {
        if (!beating(now))
            return 1.0f;
        const float t = (float)((now - start_) % kPeriodMs) / 1000.0f;
        auto bump = [](float x, float c, float w) { const float d = (x - c) / w; return std::exp(-d * d); };
        const float amp = zone_ >= 3 ? 1.0f : zone_ == 2 ? 0.85f : 0.7f;
        return 1.0f + amp * (0.11f * bump(t, 0.10f, 0.055f) + 0.06f * bump(t, 0.32f, 0.06f));
    }

    int zone() const { return zone_; }

private:
    int kind_ = 0, zone_ = 0, beats_ = 0, last_m_ = -1;
    std::string road_;
    int64_t start_ = 0;
};

}  // namespace woc

#endif
