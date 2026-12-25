/*
 * BCS NAV: Waze's turn held while CarPlay is off the centre screen.
 *
 * The card is read off the centre screen (hud_arrows.h): when the driver opens BMW's own menus, CarPlay (and Waze's
 * card) leaves the screen and the reading stops. While Waze routes its card is always on, so a card that goes away
 * far from its turn means CarPlay was hidden: the last turn stays on our cluster card, its distance counted down by
 * the car's speed (speedd's /run/bcs-nav-map/speed.json, as hudguide.js does for BMW's guidance box), until the turn
 * is passed (under 15 m left), CarPlay's card shows again, hold_s passes, or the speed is unknown for 30 s. A card
 * gone within 60 m of its turn (the turn taken, the destination reached) is not held. A gap under 1.5 s (a frame
 * between two cards) is bridged with the card as it was.
 *
 * 1.2.2: after the held turn is passed, while CarPlay is still hidden (the same hold), the next turn's side comes
 * from the white arrow Waze draws on the cluster map (map_hint: HudArrows::map_hint(), read once a second), once
 * the same for 3 s; no distance or street. The map's arrow is only trusted inside such a hold: a card seen within
 * hold_s, so not when no route runs.
 *
 * Copyright (C) 2026 BCS Automotive Solutions. GPL-3.0-or-later (with the rest of bcs-nav-map).
 */
#ifndef BCS_WAZE_HOLD_H
#define BCS_WAZE_HOLD_H

#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>

namespace bcs {

/* "30 m", "450m", "1.2 km", "1,2 km", "0.3 mi", "800 ft" to metres; -1 when not a distance */
inline double distance_metres(const std::string &d)
{
    std::string num, unit;
    size_t i = 0;
    while (i < d.size() && std::isspace((unsigned char)d[i])) i++;
    while (i < d.size() && (std::isdigit((unsigned char)d[i]) || d[i] == '.' || d[i] == ',')) num += d[i] == ',' ? '.' : d[i], i++;
    while (i < d.size() && std::isspace((unsigned char)d[i])) i++;
    while (i < d.size() && std::isalpha((unsigned char)d[i])) unit += (char)std::tolower((unsigned char)d[i]), i++;
    if (num.empty() || num == ".")
        return -1;
    const double v = std::atof(num.c_str());
    if (unit == "m") return v;
    if (unit == "km") return v * 1000.0;
    if (unit == "mi") return v * 1609.344;
    if (unit == "ft") return v * 0.3048;
    if (unit == "yd") return v * 0.9144;
    return -1;
}

/* metres as Waze writes them: "450 m" (10 m steps under 1 km), "1.2 km" */
inline std::string format_metres(double m)
{
    char b[32];
    if (m >= 1000.0) std::snprintf(b, sizeof b, "%.1f km", m / 1000.0);
    else std::snprintf(b, sizeof b, "%d m", (int)(std::lround(m / 10.0) * 10));
    return b;
}

/* 1.8.34: whether what was read off the centre screen is Waze's card. Its card always has a distance; after the engine's
 * start (CarPlay loading, BMW's own screens) an arrow alone can be read out of something else, and our card would show it
 * with no route. So a card counts from its first reading with a distance (or with Waze's arrival time), and goes on
 * counting through readings that miss the distance until none was read for kOverMs. */
class CardGate {
public:
    static const int64_t kOverMs = 15000;
    bool open(bool card, bool sure, int64_t now_ms)
    {
        if (open_ && now_ms - seen_ > kOverMs) open_ = false;
        if (card && sure) open_ = true;
        if (card && open_) seen_ = now_ms;
        return open_;
    }

private:
    bool open_ = false;
    int64_t seen_ = 0;
};

template <class R>
class WazeHold {
public:
    /* live: the card as read now (no maneuver: none); kmh: the car's speed, negative when unknown;
     * returns what our card shows: live, the last card held, or none. */
    R out(const R &live, int64_t now_ms, double kmh, int hold_s, const std::string &map_hint = std::string())
    {
        const int64_t dt = t_ < 0 ? 0 : now_ms - t_;
        t_ = now_ms;
        if (map_hint != hint_) hint_ = map_hint, hint_ms_ = now_ms;
        if (!live.maneuver.empty()) {
            last_ = live, seen_ = now_ms, driven_ = 0, no_speed_ = 0, held_ = false, session_ = false, from_map_ = false;
            metres_ = distance_metres(live.distance);
            return live;
        }
        if (session_ && last_.maneuver.empty())
            return next_from_map(now_ms, hold_s);
        if (last_.maneuver.empty())
            return R();
        const int64_t gone = now_ms - seen_;
        if (gone < 1500)
            return last_;
        if (metres_ < 60 || hold_s <= 0 || gone > (int64_t)hold_s * 1000)
            return drop();
        if (kmh >= 0) driven_ += kmh / 3.6 * dt / 1000.0, no_speed_ = 0;
        else if ((no_speed_ += dt) > 30000) return drop();
        const double left = metres_ - driven_;
        if (left < 15) {   /* passed: the next turn from the map, while CarPlay stays hidden */
            if (last_.maneuver == "arrive") return drop();   /* 1.8.5: the destination: no turn after it */
            last_ = R(), held_ = false, session_ = true;
            return next_from_map(now_ms, hold_s);
        }
        held_ = true;
        R r = last_;
        r.distance = format_metres(left);
        return r;
    }
    bool held() const { return held_; }
    bool from_map() const { return from_map_; }

private:
    R drop() { last_ = R(), held_ = false, session_ = false, from_map_ = false; return R(); }
    R next_from_map(int64_t now_ms, int hold_s)
    {
        from_map_ = false;
        if (now_ms - seen_ > (int64_t)hold_s * 1000) { session_ = false; return R(); }
        if (hint_.empty() || now_ms - hint_ms_ < 3000)
            return R();
        from_map_ = true;
        R r;
        r.maneuver = hint_;
        return r;
    }
    std::string hint_;
    int64_t hint_ms_ = 0;
    bool session_ = false, from_map_ = false;
    R last_;
    int64_t t_ = -1, seen_ = 0, no_speed_ = 0;
    double metres_ = -1, driven_ = 0;
    bool held_ = false;
};

}  // namespace bcs

#endif
