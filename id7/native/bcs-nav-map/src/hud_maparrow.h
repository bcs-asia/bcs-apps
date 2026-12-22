// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 JustAnotherPU
/* Waze's next turn read from the map itself (README.md "HUD arrows").
 * Waze's cluster stream has no instruction card (no icon, no distance, seen
 * on the car 2026-11-03): only the map, the car's chevron and, at the next
 * junction, a white arrow drawn on the route. That arrow is read here.
 *
 * The luma at or above min_luma, below the top 15% of the frame, is opened
 * (3x3: drops the chevron's 1-2 px white rim and thin text strokes) and
 * split into 8-connected parts. The arrow is the part with the most pixels
 * whose whole 7x7 neighbourhood is white (a thick stroke; text and labels
 * have none) that is not a filled box (road shields), within size limits.
 * Its two farthest-apart ends (geodesic, inside the part) are the stem and
 * the tip; the stem is the end nearer the car. The turn is the signed angle
 * between the stem's direction (stem to 30% along) and the tip's (70% to
 * the tip), right positive, named by turn_label(). The distance is not on
 * screen, so a reading has none. */
#ifndef WOC_HUD_MAPARROW_H
#define WOC_HUD_MAPARROW_H

#include <stdint.h>
#include <string>
#include <vector>

#include "hud_banner.h"

namespace woc {

struct MapArrowConfig {
    unsigned car_x = 544, car_y = 360;   /* the chevron, in frame pixels */
    unsigned min_luma = 235;
    unsigned skip_top_pct = 15;   /* Waze's labels and the sky */
};

/* straight, slight_*, left/right, sharp_*, uturn_left (any turn past 165
 * degrees: right-hand traffic) for a signed angle in degrees; slight below
 * slight_max. */
std::string turn_label(float deg, float slight_max = 45);

class MapArrowReader {
public:
    explicit MapArrowReader(const MapArrowConfig &c) : c_(c) {}
    /* The w x h luma plane (stride w). */
    Reading read(const uint8_t *y, unsigned w, unsigned h);
    /* The last arrow's angle, for the probe; 0 with none. */
    float angle() const { return angle_; }

private:
    MapArrowConfig c_;
    float angle_ = 0;
    std::vector<uint8_t> m_, e_;
    std::vector<uint32_t> ii_;
    std::vector<int> lab_, q_, dist_;
};

/* The manoeuvre card iOS draws on the centre screen (CarPlay's guidance
 * panel, seen on the car 2026-11-03: Waze's arrow icon, the distance in SF
 * Pro Bold, the street), read from the centre screen's luma. The card is
 * there when `plain` (a rect of the card right of the text) is flat. Its
 * icon is binarised (day or night alike) and read as an arrow (the
 * MapArrowReader, the stem the end nearer the icon's bottom centre): no icon
 * templates. Its distance is read with glyph templates (dist-*.pgm, made by
 * tools/hud_font_templates.py); unknown glyphs leave the distance out. Its
 * street, when a street set is given (str-*.pgm, the same tool), is read the
 * same way; one glyph under kStreetMin and there is none. */
struct CardConfig {
    /* street: on test/data/carplay-card-30m.pgm the line is at y 137-163, x
     * from 165; up 15 with lane arrows (as the distance), with room for
     * accents and descenders, short of the card's right corners */
    Rect icon{150, 26, 85, 90}, dist{236, 40, 320, 63}, plain{580, 30, 80, 80}, street{150, 114, 510, 60};
};

/* BCS NAV: where the card is. The card's top band (rows 22 and 26) is a long
 * black run (luma 24 or less; gaps of up to 8 px for its anti-aliasing),
 * 380-900 px, the same on both rows within 12 px: left-hand-drive cars have
 * it at x 141-662 (the test images), right-hand-drive cars on the right of
 * the screen, by the dock. No such run: no card (Waze's map is never that). */
struct CardPlace {
    int left = 0, width = 0;
    int top = 0;   /* 1.8.2: rows the card stands lower than usual (a menu or a banner pushed it down) */
    bool found() const { return width > 0; }
};
/* BCS NAV: a roundabout in a card's icon (fg: 1 the icon's ink, w x h): a hole of background the ink closes round
 * (2% of the icon or more, not touching its edge). Its exit: the mean direction, from the hole's centre, of the ink
 * beyond 1.9 times the hole's radius, leaving out the entry (within 35 degrees of straight down); 0 ahead, + right.
 * *hole: the hole's bounding box (the exit's number is drawn there). */
bool find_roundabout(const std::vector<uint8_t> &fg, unsigned w, unsigned h, int *exit_deg, Rect *hole);

/* BCS NAV 1.8.7: Waze's roundabout on CarPlay (photo of the car, 2026-12-19): a ring in three arcs with gaps between them,
 * the exit's number in its middle, no arm: which way the exit goes is not on it. *middle: the number's box (w 0: none) */
const int kExitUnknown = 999;   /* Reading::exit_deg then */
bool ring_of_arcs(const std::vector<uint8_t> &fg, unsigned w, unsigned h, Rect *middle);

/* BCS NAV 1.8.5: what a card's icon is besides an arrow, by its silhouette (its holes filled): the largest circle in it
 * (the ring's outside, the pin's head) and what stands out of that. A ring (its hole round the circle's middle, 0.4 of
 * its size or more) with an arm: a roundabout. Waze's destination is a map pin: a round head, nothing out of it but a
 * point straight down; or a chequered flag (three holes or more, none a ring's). Neither: an arrow, as it is read. */
enum class IconShape { Arrow, Roundabout, Pin, Flag };
IconShape icon_shape(const std::vector<uint8_t> &fg, unsigned w, unsigned h);

CardPlace locate_card(const uint8_t *y, unsigned w, unsigned h);
/* 1.8.2: where else the card may be, from the top down (at most 6): each place further down the screen with such a run
 * under an edge. CarPlay slides the card down when a menu or a banner opens over it. */
std::vector<CardPlace> locate_cards(const uint8_t *y, unsigned w, unsigned h);
/* base's rects (measured on a card at x 141, 522 wide: the test images, rows 22 and 26) moved and scaled to p. */
CardConfig place_card(const CardConfig &base, const CardPlace &p);
Rect place_rect(const Rect &r, const CardPlace &p);

class CardReader {
public:
    CardReader(const CardConfig &c, const Templates *t, const Templates *street = nullptr)
        : c_(c), rec_(t, c.icon, c.dist), street_(street, c.icon, c.street), has_street_(street) {}
    Reading read(const uint8_t *y, unsigned w, unsigned h);
    float angle() const { return angle_; }
    unsigned lines() const { return lines_; }   /* 1.8.2: the street's lines seen */
    const std::string &text() const { return text_; }   /* the distance's glyphs as read */
    std::string icon_text() const;   /* 1.8.12: the icon's ink, every 4th pixel, 4 a hex digit, rows by '/' (for the log) */

private:
    CardConfig c_;
    Recogniser rec_, street_;
    bool has_street_;
    std::vector<uint8_t> ink_;
    unsigned ink_w_ = 0;
    unsigned lines_ = 0;
    float angle_ = 0;
    std::string read_street(const uint8_t *y, unsigned w, unsigned h, int bg);
    std::string text_;
};

/* 1.8.12: a "roundabout" with an arm as far off as the route's end (30 m, within 1 km) is the destination misread. Waze's own
 * on CarPlay has no arm (ring_of_arcs), so a real one just before the destination stays one. */
bool is_destination(const Reading &r, const std::string &dist_left);

/* BCS NAV: Waze's arrival box under the card (CarPlay, the screen's lower
 * part, the card's columns): its first line "11:25 arrival", its second
 * "31 min · 24 km", read with the street set (letters and digits) on lines
 * tried every 6 px from y 400. arrival "HH:MM" and remaining ("31 min",
 * "1 h 05") empty when not read. */
struct EtaReading {
    std::string arrival, remaining, dist_left;   /* dist_left: "24 km" (1.8.2) */
    bool operator==(const EtaReading &o) const { return arrival == o.arrival && remaining == o.remaining && dist_left == o.dist_left; }
};
EtaReading read_eta(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, const Templates *street);
/* BCS NAV 1.8.19: the row Waze's card has under its black body (lane arrows, or "and then" and the turn after), copied
 * as it shows: a band of its own grey under the black (the body's luma 30 or less, the band's 31-110, the same down both
 * of its sides and from row to row within 10), 24-130 px high at a 522 px card, with ink in it. *mask: its ink (0-255,
 * the brighter the more: the recommended lanes white, the others grey), trimmed to the ink and kLaneH high, at most
 * kLaneMaxW wide; false (and *mask empty) when the card has no such row. */
const unsigned kLaneH = 30, kLaneMaxW = 300;
bool read_card_band(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, std::vector<uint8_t> *mask, unsigned *mw);
/* BCS NAV 1.8.28: the lanes as Waze really draws them (photo of the car, 2026-12-22): a row of arrows inside the black
 * card, under the road's name, small marks between them; then a thin line across the card and under it, still black, a
 * last row: an icon and where the road leads ("to Seremban / Petaling Jaya /..."). read_card_band looked for a grey row
 * under the black only, so it never found them. *mask, *mw: the lanes as read_card_band gives them (the arrows not to take
 * dimmed, so that the ones to take stand out on the HUD), its grey row still read when the card has no such lanes.
 * *toward: the last row's words ("" none, or not read). True with either. */
bool read_card_lanes(const uint8_t *y, unsigned w, unsigned h, const CardPlace &p, const Templates *street, std::vector<uint8_t> *mask,
                     unsigned *mw, std::string *toward);
/* "11?25 arrival" (the colon reads as a mark) into "11:25"; "" when not a time */
std::string parse_arrival(const std::string &text);
/* "31 min . 24 km", "1 h 5 min" into "31 min", "1 h 05"; "" when no time */
std::string parse_remaining(const std::string &text);
/* the distance at the end of that line: "24 km", "1.5 km", "300 m", "12 mi"; "" when none */
std::string parse_dist_left(const std::string &text);

/* Waze's route line on the cluster map (light blue, drawn only while it
 * navigates): the chroma samples of the 4:2:0 atlas (yuv_atlas.h) within
 * [umin, umax] x [vmin, vmax] whose luma is at least ymin, every 4th sample
 * across and down (1088x480: 8160 looked at). The colour is the car's to
 * calibrate (run map-dump, tools/route_calibrate.py): unset (umin < 0),
 * there is no answer. */
struct RouteBounds {
    int umin = -1, umax = -1, vmin = -1, vmax = -1, ymin = 0;
    unsigned min_px = 1;
    bool set() const { return umin >= 0; }
};
/* "umin,umax,vmin,vmax" (0-255 each, min <= max) into b; false when not that. */
bool parse_route_uv(const std::string &s, RouteBounds *b);
unsigned route_pixels(const uint8_t *atlas, unsigned w, unsigned h, const RouteBounds &b);
/* 1: at least min_px route samples, 0: fewer, -1: bounds unset. */
int route_state(const uint8_t *atlas, unsigned w, unsigned h, const RouteBounds &b);

/* The atlas as base.yuv (I420: Y, U, V planes) and, with ppm, base.ppm
 * (full-range BT.601, as the map shader draws it, chroma nearest), both new
 * files (open_dump); false on an error or when one exists. */
bool write_map_dump(const std::string &base, const uint8_t *atlas, unsigned w, unsigned h, bool ppm = true);

}  // namespace woc

#endif
