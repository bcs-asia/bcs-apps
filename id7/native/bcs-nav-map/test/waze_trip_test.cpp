// BCS NAV 1.8.24: Waze's arrival line kept while CarPlay is off the centre screen (src/waze_trip.h)
#include "waze_trip.h"

#include <cstdio>
#include <string>

struct E {
    std::string arrival, remaining, dist_left;
};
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
    using namespace bcs;
    ok("31 min", remaining_minutes("31 min") == 31);
    ok("1 h 05", remaining_minutes("1 h 05") == 65);
    ok("2 h 38", remaining_minutes("2 h 38") == 158);
    ok("2 h", remaining_minutes("2 h") == 120);
    ok("not a time", remaining_minutes("Jalan") < 0);
    ok("format 65: 1 h 05", format_remaining(65) == "1 h 05");
    ok("format 7: 7 min", format_remaining(7) == "7 min");
    ok("24.4 km: 24 km", format_dist_left(24400, false) == "24 km");
    ok("1540 m: 1.5 km", format_dist_left(1540, false) == "1.5 km");
    ok("846 m: 850 m", format_dist_left(846, false) == "850 m");
    ok("12 mi", format_dist_left(12 * 1609.344, true) == "12 mi");

    const E fresh{"18:42", "30 min", "24 km"}, none;
    int64_t t = 0;
    {
        WazeTrip<E> w;
        w.update(fresh, true, true, t, 60, -1, false, 240);
        ok("started from Waze's card", w.on() && w.eta(t).remaining == "30 min" && w.eta(t).dist_left == "24 km");
        for (int i = 0; i < 600; i++) { t += 1000; w.update(none, false, true, t, 72, -1, false, 240); }   // 10 min at 20 m/s
        const E e = w.eta(t);
        ok("CarPlay hidden 10 min: kept, arrival as it was", w.on() && e.arrival == "18:42");
        ok("time left counted down (" + e.remaining + ")", e.remaining == "20 min");
        ok("distance left counted down (" + e.dist_left + ")", e.dist_left == "12 km");
        R f = w.follow<R>();
        ok("no turn known: Follow the route, straight on", f.maneuver == "straight" && f.street == "Follow the route" && f.distance.empty());
        w.update(E{"18:44", "22 min", "13 km"}, true, true, t, 72, -1, false, 240);
        ok("Waze's card back: its numbers again", w.eta(t).arrival == "18:44" && w.eta(t).dist_left == "13 km");
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(fresh, true, true, t, 60, -1, false, 240);
        t += 1000;
        w.update(none, false, false, t, 60, -1, false, 240);
        ok("CarPlay disconnected: ended", !w.on() && w.eta(t).arrival.empty());
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(fresh, true, true, t, 60, 1, false, 240);
        for (int i = 0; i < 15; i++) { t += 1000; w.update(none, false, true, t, 60, 0, false, 240); }
        ok("route gone 15 s: still kept", w.on());
        for (int i = 0; i < 10; i++) { t += 1000; w.update(none, false, true, t, 60, 0, false, 240); }
        ok("route gone over 20 s: ended", !w.on());
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(E{"18:42", "1 min", "300 m"}, true, true, t, 30, -1, true, 240);
        t += 1000;
        w.update(none, false, true, t, 30, -1, false, 240);
        ok("the destination's card gone: ended", !w.on());
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(E{"18:42", "2 min", "900 m"}, true, true, t, 0, -1, false, 240);
        for (int i = 0; i < 230; i++) { t += 1000; w.update(none, false, true, t, 0, -1, false, 240); }
        ok("parked, under the time left + 2 min: still kept", w.on());
        for (int i = 0; i < 20; i++) { t += 1000; w.update(none, false, true, t, 0, -1, false, 240); }
        ok("parked past the time left + 2 min: ended", !w.on());
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(fresh, true, true, t, 60, -1, false, 0);
        t += 1000;
        w.update(none, false, true, t, 60, -1, false, 0);
        ok("hud_trip_max_min 0: not kept", !w.on());
    }
    {
        WazeTrip<E> w;
        t = 0;
        w.update(E{"18:42", "30 min", "1 km"}, true, true, t, 0, -1, false, 240);
        for (int i = 0; i < 60; i++) { t += 1000; w.update(none, false, true, t, 60, -1, false, 240); }   // 1 km at 16.7 m/s
        ok("the distance left run out: ended", !w.on());
    }
    {   /* 1.8.25: the navigation's arrival line counted between its updates */
        struct M { std::string arrival, remaining, dist_left; };
        EtaCountdown<M> c;
        t = 0;
        M src{"09:34", "2 h 48", "143 km"};
        ok("the navigation's own words first", c.out(src, t, 90).remaining == "2 h 48");
        M o;
        for (int i = 0; i < 300; i++) { t += 1000; o = c.out(src, t, 108); }   // 5 min at 30 m/s
        ok("no update for 5 min: counted (" + o.remaining + ", " + o.dist_left + ")", o.arrival == "09:34" && o.remaining == "2 h 43" && o.dist_left == "134 km");
        M next{"09:35", "2 h 44", "135 km"};
        t += 1000;
        ok("a new value: taken as it is", c.out(next, t, 108).dist_left == "135 km" && c.out(next, t, 108).arrival == "09:35");
        M none;
        ok("no arrival: nothing added", c.out(none, t + 1000, 100).remaining.empty());
    }
    std::printf(fails ? "%d FAILED\n" : "all passed\n", fails);
    return fails ? 1 : 0;
}
