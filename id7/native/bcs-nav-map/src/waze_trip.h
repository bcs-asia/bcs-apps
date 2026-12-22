/*
 * BCS NAV 1.8.24: Waze's arrival time carried on while CarPlay is off the centre screen.
 *
 * Waze sends CarPlay no route guidance, so its arrival box is read off the centre screen (hud_arrows.h) and goes
 * when BMW's menus cover CarPlay. Up to 1.8.23 the arrival line went with the held turn (waze_hold.h): 10 s after
 * the card left at the latest, or as soon as the held turn was passed. WazeTrip keeps it for the whole route:
 *
 * - the arrival time as Waze last showed it (it does not move unless Waze moves it);
 * - the time left counted down by the clock (monotonic: the phone's and the car's time zones do not matter);
 * - the distance left counted down by the car's speed (speedd's speed.json), in Waze's own unit.
 *
 * Each fresh reading from Waze's card (CarPlay in front again) starts it over from Waze's numbers. It ends when the
 * cluster stream is gone (CarPlay disconnected), Waze's destination card goes (arrived), the distance left is
 * under 50 m, the time left is 2 min past zero, Waze's route is known to be gone from the cluster map for 20 s
 * (HudArrows::route(): its line's colour, else the route ahead traced; unknown counts as there: a route cancelled
 * then ends only by the time left), or max_min passed since Waze's card was last seen (hud_trip_max_min, 0: off,
 * the line goes with the held turn as before).
 *
 * While no turn is known (the held one passed and the map's arrow gives none), our card shows "Follow the route"
 * straight on with the arrival line (follow()), so the arrival time stays on the cluster and the HUD.
 *
 * Copyright (C) 2026 BCS Automotive Solutions. GPL-3.0-or-later (with the rest of bcs-nav-map).
 */
#ifndef BCS_WAZE_TRIP_H
#define BCS_WAZE_TRIP_H

#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>

#include "waze_hold.h"

namespace bcs {

/* "31 min", "1 h 05", "2 h 38", "45" into minutes; -1 when not a time */
inline int remaining_minutes(const std::string &s)
{
    int h = -1, m = -1;
    if (std::sscanf(s.c_str(), "%d h %d", &h, &m) == 2 && h >= 0 && m >= 0) return h * 60 + m;
    if (std::sscanf(s.c_str(), "%d h", &h) == 1 && h >= 0 && s.find('h') != std::string::npos) return h * 60;
    if (std::sscanf(s.c_str(), "%d", &m) == 1 && m >= 0) return m;
    return -1;
}

/* minutes as the card writes them: "12 min", "1 h 05" */
inline std::string format_remaining(int min)
{
    char b[32];
    if (min < 60) std::snprintf(b, sizeof b, "%d min", min < 0 ? 0 : min);
    else std::snprintf(b, sizeof b, "%d h %02d", min / 60, min % 60);
    return b;
}

/* metres in the unit Waze used ("mi" or "km"): "24 km" from 10 on, "1.5 km", "850 m"; "12 mi", "0.8 mi" */
inline std::string format_dist_left(double m, bool miles)
{
    char b[32];
    if (m < 0) m = 0;
    if (miles) {
        const double mi = m / 1609.344;
        if (mi >= 10) std::snprintf(b, sizeof b, "%d mi", (int)std::lround(mi));
        else std::snprintf(b, sizeof b, "%.1f mi", mi);
    } else if (m >= 10000) std::snprintf(b, sizeof b, "%d km", (int)std::lround(m / 1000.0));
    else if (m >= 1000) std::snprintf(b, sizeof b, "%.1f km", m / 1000.0);
    else std::snprintf(b, sizeof b, "%d m", (int)(std::lround(m / 10.0) * 10));
    return b;
}

template <class E>
class WazeTrip {
public:
    /* fresh: Waze's arrival box as read now off the centre screen (empty arrival: none read);
     * card_live: Waze's card is on the centre screen now; stream_ok: CarPlay's cluster stream is live;
     * kmh: the car's speed, negative when unknown; route: Waze's line on the cluster map (1, 0, -1 unknown). */
    void update(const E &fresh, bool card_live, bool stream_ok, int64_t now_ms, double kmh, int route, bool arriving,
                int max_min)
    {
        const int64_t dt = t_ < 0 ? 0 : now_ms - t_;
        t_ = now_ms;
        if (card_live) arriving_ = arriving;
        else if (arriving_ && on_) { stop(); return; }   /* the destination's card gone: arrived */
        if (!fresh.arrival.empty()) {
            base_ = fresh, base_ms_ = now_ms, driven_ = 0, no_route_ms_ = 0;
            rem_min_ = remaining_minutes(fresh.remaining);
            left_m_ = distance_metres(fresh.dist_left);
            miles_ = fresh.dist_left.find("mi") != std::string::npos;
            on_ = true;
            if (card_live) seen_ms_ = now_ms;
            return;
        }
        if (card_live) seen_ms_ = now_ms;
        if (!on_) return;
        if (!stream_ok || max_min <= 0 || now_ms - seen_ms_ > (int64_t)max_min * 60000) { stop(); return; }
        if (kmh > 0) driven_ += kmh / 3.6 * dt / 1000.0;
        if (route == 0) no_route_ms_ += dt;
        else no_route_ms_ = 0;
        if (no_route_ms_ > 20000) { stop(); return; }
        if (left_m_ >= 0 && left_m_ - driven_ < 50) { stop(); return; }
        if (rem_min_ >= 0 && now_ms - base_ms_ > ((int64_t)rem_min_ + 2) * 60000) { stop(); return; }
    }
    bool on() const { return on_; }
    /* The arrival line now: Waze's as read, the time and distance left counted down since. */
    E eta(int64_t now_ms) const
    {
        if (!on_) return E();
        E e = base_;
        const int64_t gone_ms = now_ms - base_ms_;
        if (gone_ms < 1500) return e;   /* fresh: Waze's own words */
        if (rem_min_ >= 0) {
            const int left = rem_min_ - (int)(gone_ms / 60000);   /* whole minutes gone: never ahead of Waze */
            e.remaining = format_remaining(left < 0 ? 0 : left);
        }
        if (left_m_ >= 0) e.dist_left = format_dist_left(left_m_ - driven_, miles_);
        return e;
    }
    /* What our card shows while no turn is known and the trip goes on: straight on, "Follow the route", no distance. */
    template <class R>
    R follow() const
    {
        R r;
        r.maneuver = "straight";
        r.street = "Follow the route";
        return r;
    }

private:
    void stop() { on_ = false, arriving_ = false, base_ = E(), rem_min_ = -1, left_m_ = -1, driven_ = 0, no_route_ms_ = 0; }
    E base_;
    bool on_ = false, miles_ = false, arriving_ = false;
    int rem_min_ = -1;
    double left_m_ = -1, driven_ = 0;
    int64_t t_ = -1, base_ms_ = 0, seen_ms_ = 0, no_route_ms_ = 0;
};

/* BCS NAV 1.8.25: the arrival line of the phone's own guidance (Google Maps, Apple Maps) and of the navigation's route
 * box, counted between the navigation's updates. Its finalDestinationInfo comes only when it changes (none while the
 * car stands, sometimes none for minutes with Google Maps), so the time left and the distance left stood still on the
 * card. Each new value from the navigation starts it over; between them the time left counts down by the clock (whole
 * minutes gone) and the distance left by the car's speed. The arrival time itself is the navigation's. */
template <class M>
class EtaCountdown {
public:
    /* src: the manoeuvre as the navigation gives it (arrival, remaining, dist_left); returns it with the time and
     * distance left counted since they last changed. */
    M out(const M &src, int64_t now_ms, double kmh)
    {
        const int64_t dt = t_ < 0 ? 0 : now_ms - t_;
        t_ = now_ms;
        if (src.arrival.empty() && src.remaining.empty() && src.dist_left.empty()) {   /* 1.8.30: the distance alone counts too */
            base_arrival_.clear(), base_rem_.clear(), base_dist_.clear();
            return src;
        }
        if (src.arrival != base_arrival_ || src.remaining != base_rem_ || src.dist_left != base_dist_) {
            base_arrival_ = src.arrival, base_rem_ = src.remaining, base_dist_ = src.dist_left;
            base_ms_ = now_ms, driven_ = 0;
            rem_min_ = remaining_minutes(src.remaining);
            left_m_ = distance_metres(src.dist_left);
            miles_ = src.dist_left.find("mi") != std::string::npos;
            return src;
        }
        if (kmh > 0) driven_ += kmh / 3.6 * dt / 1000.0;
        M m = src;
        const int64_t gone = now_ms - base_ms_;
        if (rem_min_ > 0) {
            const int left = rem_min_ - (int)(gone / 60000);
            m.remaining = format_remaining(left < 1 ? 1 : left);
        }
        if (left_m_ > 0) m.dist_left = format_dist_left(left_m_ - driven_ < 0 ? 0 : left_m_ - driven_, miles_);
        return m;
    }

private:
    std::string base_arrival_, base_rem_, base_dist_;
    int64_t t_ = -1, base_ms_ = 0;
    int rem_min_ = -1;
    double left_m_ = -1, driven_ = 0;
    bool miles_ = false;
};

}  // namespace bcs

#endif
