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
    ok("500 m (teal): no impulse", !h.beating(1050) && h.scale(1100) == 1.0f);
    h.on(3, "A", "290 m", 5000);
    ok("300 m (amber): one impulse", h.beating(5050) && h.scale(5060) > 1.05f);
    bool down = true;
    float prev = h.scale(5070);   /* the peak: about 66 ms in */
    for (int t = 5080; t < 5600; t += 10) { const float v = h.scale(t); if (v > prev + 1e-6f || v < 1.0f) down = false; prev = v; }
    ok("it eases back without bouncing (never rises again, never under 1)", down);
    ok("and rests after 0.6 s", !h.beating(5000 + Heartbeat::kImpulseMs) && h.scale(5000 + Heartbeat::kImpulseMs + 1) == 1.0f);
    h.on(3, "A", "250 m", 6000);
    ok("still amber: no second impulse", !h.beating(6010));
    h.on(3, "A", "90 m", 9000);
    ok("100 m (red): one impulse, a bigger one", h.beating(9050) && h.scale(9050) > 1.07f && !h.beating(9000 + Heartbeat::kImpulseMs));
    h.on(0, "", "", 70000);
    ok("no manoeuvre: still", !h.beating(70001));
    h.on(5, "B", "250 m", 71000);
    ok("the next turn: from the start (amber again)", h.beating(71010));
    std::printf(fails ? "FAILED\n" : "all ok\n");
    return fails ? 1 : 0;
}
