// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BCS Automotive Solutions
/* BCS NAV: the turn card's impulse (1.2.3; it was a repeating lub-dub heartbeat). One impulse when the card's colour
 * changes to amber (entering 300 m) and one when it changes to red (entering 100 m): a fast swell (40 ms) easing
 * back to rest (about 0.6 s), never below its size and never bouncing back. Nothing far off or within 500 m (cyan,
 * teal). A new manoeuvre or a distance growing again (a reroute) starts over. Distances the navigation gives in ft / yd / mi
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
            beats_ = z >= 2 ? 1 : 0;   // an impulse on turning amber and on turning red only
        }
    }

    static const int kImpulseMs = 600;

    bool beating(int64_t now) const { return beats_ != 0 && now - start_ < kImpulseMs; }

    /* 1 + a * (1 - e^(-t/40 ms)) * e^(-t/170 ms) * (1 - (t/600 ms)^4): one hump, back to 1 smoothly at kImpulseMs */
    float scale(int64_t now) const
    {
        if (!beating(now))
            return 1.0f;
        const float t = (float)(now - start_) / 1000.0f;
        const float a = zone_ >= 3 ? 0.16f : 0.12f;
        const float q = t / (kImpulseMs / 1000.0f), tail = 1.0f - q * q * q * q;   /* to exactly 1, no step */
        return 1.0f + a * (1.0f - std::exp(-t / 0.04f)) * std::exp(-t / 0.17f) * tail;
    }

    int zone() const { return zone_; }

private:
    int kind_ = 0, zone_ = 0, beats_ = 0, last_m_ = -1;
    std::string road_;
    int64_t start_ = 0;
};

}  // namespace woc

#endif
