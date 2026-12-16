// BCS NAV: Waze's turn held while CarPlay is off the centre screen (src/waze_hold.h)
#include "waze_hold.h"

#include <cstdio>
#include <string>

struct R {
    std::string maneuver, distance, street;
};

static int fails = 0;
static void ok(const std::string &what, bool c)
{
    std::printf("%s %s\n", c ? "ok  " : "FAIL", what.c_str());
    if (!c) fails++;
}

int main()
{
    using bcs::distance_metres;
    ok("30 m", distance_metres("30 m") == 30);
    ok("1,2 km", distance_metres("1,2 km") == 1200);
    ok("450m", distance_metres("450m") == 450);
    ok("not a distance", distance_metres("Jalan") < 0);
    ok("format 446 m: 450 m", bcs::format_metres(446) == "450 m");
    ok("format 1234 m: 1.2 km", bcs::format_metres(1234) == "1.2 km");

    bcs::WazeHold<R> h;
    R card{"left", "500 m", "Jalan Ipoh"}, none;
    int64_t t = 0;
    ok("a live card shown", h.out(card, t, 40, 600).distance == "500 m");
    t += 1000;
    ok("a gap under 1.5 s: the card as it was", h.out(none, t, 36, 600).distance == "500 m" && !h.held());
    R r;
    for (int i = 0; i < 10; i++) { t += 1000; r = h.out(none, t, 36, 600); }   // 36 km/h = 10 m/s
    ok("CarPlay hidden: held, counted down (" + r.distance + ")", h.held() && r.maneuver == "left" && r.street == "Jalan Ipoh" && (r.distance == "390 m" || r.distance == "400 m"));
    for (int i = 0; i < 40; i++) { t += 1000; r = h.out(none, t, 36, 600); }
    ok("the turn passed: none", r.maneuver.empty() && !h.held());

    bcs::WazeHold<R> near;
    near.out(R{"right", "40 m", ""}, 0, 20, 600);
    ok("gone 40 m before its turn (taken): not held", near.out(none, 2000, 20, 600).maneuver.empty());

    bcs::WazeHold<R> back;
    back.out(card, 0, 30, 600);
    back.out(none, 3000, 30, 600);
    ok("CarPlay back: the live card", back.out(R{"right", "200 m", ""}, 4000, 30, 600).distance == "200 m" && !back.held());

    bcs::WazeHold<R> stop;
    stop.out(card, 0, 0, 600);
    R s;
    for (int64_t u = 1000; u <= 40000; u += 1000) s = stop.out(none, u, -1, 600);
    ok("no speed for over 30 s: none", s.maneuver.empty());

    bcs::WazeHold<R> cap;
    cap.out(card, 0, 0, 5);
    R c2;
    for (int64_t u = 1000; u <= 6000; u += 1000) c2 = cap.out(none, u, 0, 5);
    ok("stopped at the lights past hold_s: none", c2.maneuver.empty());
    std::printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
