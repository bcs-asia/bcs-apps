// BCS NAV: Waze's turn held while CarPlay is off the centre screen (src/waze_hold.h)
#include "carplay_streams.h"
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
    {   /* 1.2.2: the next turn from the cluster map's arrow, after the held turn, CarPlay still hidden */
        bcs::WazeHold<R> m;
        m.out(R{"left", "100 m", "Jalan A"}, 0, 36, 600, "");
        R x;
        int64_t u = 0;
        for (int i = 0; i < 12; i++) { u += 1000; x = m.out(none, u, 36, 600, "right"); }   /* 100 m at 10 m/s */
        ok("passed, the map's arrow right for 3 s: right, no distance (" + x.maneuver + ")", x.maneuver == "right" && x.distance.empty() && m.from_map());
        u += 1000;
        x = m.out(none, u, 36, 600, "left");
        ok("the map's arrow changed: none until it holds 3 s", x.maneuver.empty());
        for (int i = 0; i < 3; i++) { u += 1000; x = m.out(none, u, 36, 600, "left"); }
        ok("then left", x.maneuver == "left");
        x = m.out(R{"straight", "2.0 km", ""}, u + 500, 36, 600, "left");
        ok("CarPlay back: the card", x.maneuver == "straight" && !m.from_map());
        bcs::WazeHold<R> idle;
        R y;
        for (int64_t v = 0; v < 10000; v += 1000) y = idle.out(none, v, 0, 600, "right");
        ok("no card seen (no route): the map's arrow never shown", y.maneuver.empty());
    }
    {   /* 1.8.34: only what is surely Waze's card */
        bcs::CardGate g;
        ok("an arrow alone (the start, no route): no card", !g.open(true, false, 1000) && !g.open(true, false, 60000));
        ok("with a distance: the card", g.open(true, true, 61000));
        ok("a reading that misses it: still the card", g.open(true, false, 62000) && g.open(false, false, 70000) && g.open(true, false, 71000));
        ok("none for a while: over", !g.open(true, false, 71000 + bcs::CardGate::kOverMs + 1));
    }
    {   /* 1.2.2: the streams probe's rates */
        const std::string r = bcs::stream_rates({{6030, 1000}, {6031, 500}}, {{6030, 12001000}, {6031, 250500}}, 10000);
        ok("stream rates (" + r + ")", r == "6030 1.20 MB/s, 6031 25 kB/s");
        ok("a query runs (this host's own sockets; no crash)", bcs::carplay_streams(0).size() < 100000);
    }
    std::printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
