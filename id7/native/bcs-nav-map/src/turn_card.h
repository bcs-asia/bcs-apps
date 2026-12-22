// SPDX-License-Identifier: GPL-3.0-or-later
/* The turn card: the next manoeuvre (an arrow, the distance to it and the
 * road it leads to) as a small RGBA picture drawn over the cluster map
 * (MapFeed::set_card), below the phone's own UI or over the top of it, as
 * turn_card_setting.h says.
 *
 * The card is kTurnCardW x kTurnCardH, straight alpha: a dark rounded plate,
 * the arrow in its left square, the distance on the first line and the road
 * on the second. With an arrival time, a segment of its own at the right,
 * after a thin grey divider: the time in the distance's bold over the time
 * left in grey; the text left of it ends before the divider. Below the
 * arrow it is compact, kTurnCardCompactH high: the arrow smaller and the
 * distance and road side by side on one line, the segment at its end (the
 * time left after the time only where some of the road still fits). The
 * arrows are drawn as BMW's own are: a heavy white way to go, the roads not
 * taken grey, a right-hand kind the mirror of its left-hand one. The text
 * is antialiased Roboto (card_font.h), accents and all; a line that does
 * not fit ends in an ellipsis. */
#ifndef WOC_TURN_CARD_H
#define WOC_TURN_CARD_H

#include <stdint.h>
#include <string>
#include <vector>

namespace woc {

const unsigned kTurnCardW = 360, kTurnCardH = 56, kTurnCardCompactH = 34;
/* Where the card goes in the 1088x480 map, by its top-left corner: centred
 * on the part the cluster shows in full (x 306-782). On photos of a car's
 * cluster (iDrive 7, Google Maps over CarPlay, 2026-11-21) the map shows
 * from its top row down to about y 453 in the middle, the phone's position
 * arrow's circle spans about y 336-386 and the street name the phone writes
 * under it about y 389-415. Bottom is the compact card, between that name
 * and where the cluster's frame ends the map: a two-line card there (at
 * 392) covered the name, and at 344 the arrow. Top is near the map's top
 * edge: at the top of the phone's safe area (y 72) some 70 rows of map
 * showed above the card. */
const int kTurnCardX = 364, kTurnCardBottomY = 418, kTurnCardTopY = 16;

struct Maneuver {
    enum Kind {
        None,   /* no manoeuvre: no card */
        Straight,
        SlightLeft,
        Left,
        SharpLeft,
        SlightRight,
        Right,
        SharpRight,
        UTurn,        /* back over the left, as where traffic keeps right */
        UTurnRight,   /* back over the right, as where traffic keeps left */
        KeepLeft,     /* a fork's left branch, the right one grey */
        KeepRight,
        ExitLeft,     /* off a motorway to the left, the motorway grey */
        ExitRight,
        Roundabout,   /* the ring, and its exit at exit_deg */
        Arrive,       /* the destination: a flag */
        ArriveLeft,   /* the destination on the left of the road */
        ArriveRight,
        Other,  /* a manoeuvre whose arrow is not known (route_box.h): a plain mark */
    };
    Kind kind = None;
    /* Roundabout: where its exit leads, in degrees clockwise from straight
     * ahead (-90 left, 0 straight on, 90 right, 180 back), driven round
     * anticlockwise as where traffic keeps right */
    int exit_deg = 0;
    /* BCS NAV: a roundabout driven round clockwise (where traffic keeps left: Malaysia, Singapore, the UK),
     * drawn mirrored, its exit still at exit_deg; and which exit (1 the first; 0 not known), shown before
     * the road as "2nd exit" */
    bool clockwise = false;
    int exit_no = 0;
    std::string distance;   /* as shown: "200 m" */
    std::string road;       /* the road after the manoeuvre, or its description */
    std::string arrival;    /* the arrival time at the destination, "HH:MM"; "" none */
    std::string remaining;  /* the time left to it, "12 min", "1 h 05"; only with arrival */
    std::string dist_left;  /* BCS NAV: the distance left to it, "18 km", "850 m"; "" not known (arrival.h) */
    /* BCS NAV 1.8.19: the row under Waze's card as it shows (its lanes, or "and then" and the turn after): an ink mask
     * lanes_w x kLaneRows (hud_maparrow.h read_card_band); empty: none. On the HUD's card under the road. */
    std::vector<uint8_t> lanes;
    unsigned lanes_w = 0;
    std::string toward;   /* 1.8.28: where the road leads, as on the exit's sign: "to Seremban / Petaling Jaya"; "" none */

    bool operator==(const Maneuver &o) const
    {
        return kind == o.kind && exit_deg == o.exit_deg && clockwise == o.clockwise && exit_no == o.exit_no && distance == o.distance && road == o.road &&
               arrival == o.arrival && remaining == o.remaining && dist_left == o.dist_left && lanes_w == o.lanes_w && lanes == o.lanes && toward == o.toward;
    }
    bool operator!=(const Maneuver &o) const { return !(*this == o); }
};

/* The kind by its name on the control socket ("straight", "slight_left",
 * "left", "sharp_left", "slight_right", "right", "sharp_right", "uturn",
 * "uturn_right", "keep_left", "keep_right", "exit_left", "exit_right",
 * "roundabout", "arrive", "arrive_left", "arrive_right", "other", "none");
 * false for another name. */
bool maneuver_kind(const std::string &name, Maneuver::Kind *out);

/* The card for m as kTurnCardW * kTurnCardH * 4 bytes of RGBA; compact,
 * kTurnCardW * kTurnCardCompactH, all on one line. */
/* BCS NAV 1.8.2: with tall, a road too long for one line goes on (4 lines at most) and the card is as high as it needs:
 * *tall, kTurnCardH to kTurnCardMaxH, rows of rgba. */
const unsigned kTurnCardMaxH = 160;
void render_turn_card(const Maneuver &m, std::vector<uint8_t> *rgba, bool compact = false, unsigned *tall = nullptr);

/* BCS NAV: the ETA strip, kTurnCardW x kEtaH RGBA: "14:58 ETA | 27 min | 18 km" on a see-through pill as wide as
 * its text, centred; each part only where known; all transparent with none of them or no manoeuvre. */
const unsigned kEtaH = 30;
/* where the strip goes in the 1088x480 map: centred, at the bottom of the part the cluster shows (above the
 * frame's bottom edge at about y 453) */
const int kEtaX = 364, kEtaY = 420;
/* BCS NAV 1.0.4: on the map both are drawn bigger, by kCardScale about their centres, the card at the top and the
 * ETA strip right under it (the bottom keeps clear of the phone's own position arrow); the y here are the unscaled
 * rects' tops, so that the scaled card's top is at about 14 and the strip 6 px under it */
const float kCardScale = 1.35f;
/* BCS NAV 1.3.1: the card's top kCardTop px down the map, clear of the cluster's M logo above the map's top middle
 * (the card's top lay over it on the car at 14) */
const int kCardTop = 50;
const int kCardBigY = kCardTop + (int)(kTurnCardH * kCardScale / 2) - (int)kTurnCardH / 2;
const int kEtaBigY = kCardTop + (int)(kTurnCardH * kCardScale) + 6 + (int)(kEtaH * kCardScale / 2) - (int)kEtaH / 2;
void render_eta_strip(const Maneuver &m, std::vector<uint8_t> *rgba);

/* BCS NAV 1.7.0: the head-up display's card, kTurnCardW x kTurnCardH RGBA, its content in the left kHudW pixels: the
 * arrow, then two lines: the distance with the arrival time at the right end, and the road under them (no road: the
 * arrival time there). No plate, frame or bar: on the windscreen every lit line is in the view of the road. */
const unsigned kLaneRows = 30;   /* 1.8.19: Maneuver::lanes' height (hud_maparrow.h kLaneH) */
const unsigned kHudW = 300;   /* 1.8.2: the arrival time, the time and the distance left on a line of their own at the foot */
/* 1.8.3: all of it against the right end (x kHudW), and the arrival line in the last kHudEtaH rows (*eta_h; 0: none), so
 * bcs-nav-d can put it in the HUD's bottom right corner, beside the car's speed. */
const unsigned kHudEtaH = 24;
void render_hud_card(const Maneuver &m, std::vector<uint8_t> *rgba, unsigned *tall = nullptr, unsigned *eta_h = nullptr);

}  // namespace woc

#endif
