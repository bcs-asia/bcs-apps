// SPDX-License-Identifier: GPL-3.0-or-later
// BCS NAV: the turn card's heartbeat (src/heartbeat.h).
#include <cstdio>
#include "heartbeat.h"
using namespace woc;
static int fails = 0;
static void ok(const char *what, bool v) { std::printf("%s %s\n", v ? "ok  " : "FAIL", what); if (!v) fails++; }
int main()
{
    ok("distances", distance_m("350 m") == 350 && distance_m("1,2 km") == 1200 && distance_m("0.3 mi") == 483 &&
                        distance_m("500 ft") == 152 && distance_m("") == -1 && distance_m("km") == -1);
    Heartbeat h;
    h.on(3, "A", "800 m", 0);
    ok("beyond 500 m: still", !h.beating(10) && h.scale(10) == 1.0f);
    h.on(3, "A", "480 m", 1000);
    ok("500 m: it beats", h.beating(1050) && h.scale(1100) > 1.05f);
    ok("500 m: two beats", !h.beating(1000 + 2 * Heartbeat::kPeriodMs + 1));
    h.on(3, "A", "290 m", 5000);
    ok("300 m: three beats", h.beating(5000 + 3 * Heartbeat::kPeriodMs - 5) && !h.beating(5000 + 3 * Heartbeat::kPeriodMs + 1));
    h.on(3, "A", "90 m", 9000);
    ok("100 m: until the turn", h.beating(9000 + 60000));
    h.on(0, "", "", 70000);
    ok("no manoeuvre: still", !h.beating(70001));
    h.on(5, "B", "450 m", 71000);
    ok("the next turn: from the start", h.beating(71010));
    std::printf(fails ? "FAILED\n" : "all ok\n");
    return fails ? 1 : 0;
}
