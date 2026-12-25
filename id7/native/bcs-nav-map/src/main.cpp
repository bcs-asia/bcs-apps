// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu
/* bcs-nav-map: decode the captured CarPlay 2nd-screen H.264 (the Waze/Maps
 * cluster map) and hand it to the shared cluster renderer (bcs-nav-render),
 * which draws it in a cluster slot. The service runs from boot, so it decodes
 * from the stream's first keyframe; the map goes up with the first non-blank
 * picture and comes down when the stream ends, freezes or stays blank
 * (map_feed.h, freeze_watch.h). On the cluster the map goes on its map slot
 * (map_feeds.h). The control socket reports its status and log to the app.
 *
 *   bcs-nav-map [-c FILE] [-s key=value]...     serve the control socket
 *   bcs-nav-map [-c FILE] bench-pack I420_FILE  time the packed-motion packing
 *
 * The settings are the shipped configuration's (-c), any -s, the app's saved
 * ones (state_file, map_state_file) and the opt-in ones (features_file).
 *
 * The H.264 reaches this tool through the sink the carplay patch points at
 * (patch/carplay_patch.js --sink/--capture), after the patch advertises the 2nd
 * display and makes CarPlay self-start the stream (PATCH.md Edits 1 and 3). It
 * receives on the media bus (avb_stream, the AVB capture mode), a local UDP
 * socket (udp_port) and the FIFO. README.md. */
#include <algorithm>
#include <cerrno>
#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ctime>
#include <sys/stat.h>
#include <fcntl.h>
#include <poll.h>
#include <pthread.h>
#include <sys/signalfd.h>
#include <unistd.h>
#include <vector>

#include "alt_screen.h"
#include "card_choice.h"
#include "config.h"
#include "control.h"
#include "opt_in.h"
#include "guide_setting.h"
#include "cluster_nav_view.h"
#include "guidance_link.h"
#include "turn_card_setting.h"
#include "head_unit.h"
#include "keys.h"
#include "log.h"
#include "block_pack.h"
#include "map_feed.h"
#include "map_feeds.h"
#include "bcs_card_file.h"
#include "hud_arrows.h"
#include "waze_hold.h"
#include "waze_trip.h"
#include "carplay_streams.h"
#include "map_geometry.h"
#include "map_state.h"
#include "refused.h"
#include "video_producer.h"
#include "yuv_atlas.h"

using namespace cld;
using namespace woc;
using crk::atlas_height;
using crk::block_bytes;
using crk::pack_blocks;
using crk::texture_size_error;

/* component.json's version, given by the target build. */
#ifndef WOC_VERSION
#define WOC_VERSION ""
#endif

namespace {

/* The local conf earlier versions read, kept on the unit for a downgrade.
 * This version does not read it. */
const char kUnreadLocalConf[] = "/var/opt/bcs-nav-map/bcs-nav-map.local.conf";

/* turn_card_blocked: why the turn card gets no manoeuvres
 * (cluster_nav_view.h), "" when nothing keeps them away. */
std::string status_line(const FeedStatus &s, const char *turn_card, const char *turn_card_blocked,
                        const std::string &guidance_info = "")
{
    return "{\"ev\":\"status\",\"state\":" + json_escape(s.state) + ",\"target\":" + json_escape(s.target) +
           ",\"page\":" + json_escape(s.page) + ",\"reason\":" + json_escape(s.reason) +
           ",\"upload_cap_kb_per_s\":" + std::to_string(s.upload_cap_kb) +
           ",\"upload_reason\":" + json_escape(s.upload_reason) +
           ",\"hide_bmw_guidance\":" + (s.guide_hold ? "1" : "0") +
           ",\"guide_disabled\":" + (s.guide_disabled ? "1" : "0") +
           ",\"cluster\":" + (s.cluster ? "1" : "0") +
           ",\"hud\":" + (s.hud ? "1" : "0") + ",\"hud_state\":" + json_escape(s.hud_state) +
           ",\"hud_width_pct\":" + std::to_string(s.hud_width_pct) +
           ",\"hud_x\":" + std::to_string(s.hud_offset_x) + ",\"hud_y\":" + std::to_string(s.hud_offset_y) +
           ",\"hud_keep_shown\":" + (s.hud_keep_shown ? "1" : "0") +
           ",\"turn_card\":" + json_escape(turn_card) +
           /* only while a cluster setting keeps the card's manoeuvres away */
           (*turn_card_blocked ? ",\"turn_card_blocked\":" + json_escape(turn_card_blocked) : std::string()) +
           /* only while hosted: otherwise the line is as it always was */
           (s.hosted ? ",\"hosted\":1" : "") +
           /* BCS NAV: where the card's manoeuvres come from, for the app's page */
           (guidance_info.empty() ? std::string() : ",\"guidance\":" + guidance_info) + "}";
}

class Server : public Control::Handler {
public:
    Server(MapFeeds *feeds, GuideSetting *guide, TurnCardSetting *card) : feeds_(feeds), guide_(guide), card_(card) {}
    void set_control(Control *c) { control_ = c; }

    /* cluster and hud turn the map on each off or on ("on"), hud also sizes
     * and places the HUD's; the map itself comes and goes with the stream.
     * guide is the app's switch for BMW's turn box (guide_setting.h). */
    void on_command(const std::map<std::string, std::string> &msg) override
    {
        const std::string &cmd = msg.at("cmd");
        auto hide = msg.find("hide");
        auto pct = msg.find("hud_width_pct");
        auto hx = msg.find("hud_x"), hy = msg.find("hud_y"), on = msg.find("on");
        auto keep = msg.find("hud_keep_shown");
        if (cmd == "guide" && hide != msg.end() && guide_->set(hide->second)) {
            log_info("guide: BMW's turn box %s while the map shows", guide_->hide() ? "hidden" : "shown");
            feeds_->set_guide_hold(guide_->hide());
        } else if (cmd == "turn_card" && msg.count("mode") && card_->set(msg.at("mode"))) {
            /* the turn card over the map off, or where it goes (turn_card_setting.h) */
            log_info("turn card: %s", card_->name());
            feeds_->set_turn_card(card_->mode() != TurnCardSetting::Off, card_->mode() == TurnCardSetting::Top);
        } else if (cmd == "maneuver" && msg.count("kind")) {
            /* a manoeuvre for the turn card, the app's example: shown over
             * the navigation's until kind none comes, or for
             * CardChoice::kExampleMs at most (card_choice.h) */
            Maneuver m;
            if (!maneuver_kind(msg.at("kind"), &m.kind)) {
                log_warn("maneuver: unknown kind %s", msg.at("kind").c_str());
            } else {
                if (msg.count("distance"))
                    m.distance = msg.at("distance");
                if (msg.count("road"))
                    m.road = msg.at("road");
                if (msg.count("exit"))
                    m.exit_deg = (int)std::strtol(msg.at("exit").c_str(), nullptr, 10) % 360;
                /* BCS NAV: the example's ETA strip */
                if (msg.count("arrival"))
                    m.arrival = msg.at("arrival");
                if (msg.count("remaining"))
                    m.remaining = msg.at("remaining");
                if (msg.count("dist_left"))
                    m.dist_left = msg.at("dist_left");
                choice_.set_example(m, now_ms());
                show_maneuver();
            }
        } else if (cmd == "cluster" && on != msg.end() && (on->second == "0" || on->second == "1")) {
            feeds_->set_cluster(on->second == "1");
        } else if (cmd == "hud" && (on != msg.end() || pct != msg.end() || hx != msg.end() || hy != msg.end() ||
                                    keep != msg.end())) {
            if (on != msg.end()) {
                if (on->second == "0" || on->second == "1")
                    feeds_->set_hud(on->second == "1");
                else
                    log_warn("hud: on must be 0 or 1, not %s", on->second.c_str());
            }
            if (pct != msg.end()) {
                const long v = std::strtol(pct->second.c_str(), nullptr, 10);
                if (v == 0 || (v >= 20 && v <= 100)) {
                    log_info("hud: map %ld%% wide", v);
                    feeds_->set_hud_width((unsigned)v);
                } else {
                    log_warn("hud: width %s out of range (0, or 20-100)", pct->second.c_str());
                }
            }
            /* and where it is: moved from the centre, in HUD pixels (-800..800 each; held inside the HUD) */
            if (hx != msg.end() || hy != msg.end()) {
                const long x = hx != msg.end() ? std::strtol(hx->second.c_str(), nullptr, 10) : feeds_->hud_offset_x();
                const long y = hy != msg.end() ? std::strtol(hy->second.c_str(), nullptr, 10) : feeds_->hud_offset_y();
                if (x >= -800 && x <= 800 && y >= -800 && y <= 800) {
                    log_info("hud: map moved %+ld,%+ld from the centre", x, y);
                    feeds_->set_hud_offset((int)x, (int)y);
                } else {
                    log_warn("hud: offset %ld,%ld out of range (-800..800)", x, y);
                }
            }
            /* and whether it stays shown over BMW's pop-ups */
            if (keep != msg.end()) {
                if (keep->second == "0" || keep->second == "1")
                    feeds_->set_hud_keep_shown(keep->second == "1");
                else
                    log_warn("hud: hud_keep_shown must be 0 or 1, not %s", keep->second.c_str());
            }
        } else {
            log_warn("control: unknown or malformed command %s", cmd.c_str());
        }
    }
    void on_owner_connected() override
    {
        log_seq_ = 0;
        last_.clear();
    }
    /* The map does not depend on the app: it stays while CarPlay is on the
     * CID and the app's page is hidden. */
    void on_owner_gone() override {}

    /* The navigation's next manoeuvre (guidance_link.h); none while it
     * does not guide. */
    void set_guided(const Maneuver &m)
    {
        choice_.set_guided(m);
        show_maneuver();
    }

    /* Each pass of the main loop: the app's example ends once its time is
     * up, whether or not the app's own end came. */
    void tick(int64_t now)
    {
        if (choice_.expire(now)) {
            log_info("turn card: the app's example ends");
            show_maneuver();
        }
    }

    void report_logs()
    {
        if (control_->owner_fd() < 0)
            return;
        std::vector<std::string> lines;
        log_lines_since(&log_seq_, &lines);
        for (const std::string &l : lines)
            control_->send("{\"ev\":\"log\",\"line\":" + json_escape(l) + "}");
    }

    void report(const std::string &status)
    {
        if (control_->owner_fd() < 0)
            return;
        if (status != last_) {
            last_ = status;
            control_->send(status);
        }
        report_logs();
    }

private:
    /* The card shows the app's example while it lasts, the navigation's
     * manoeuvre otherwise (card_choice.h). */
    void show_maneuver() { feeds_->set_maneuver(choice_.shown()); }

    MapFeeds *feeds_;
    GuideSetting *guide_;
    TurnCardSetting *card_;
    CardChoice choice_;
    Control *control_ = nullptr;
    uint64_t log_seq_ = 0;
    std::string last_;
};

/* BCS NAV 1.2.1: the car's speed speedd.js writes ({"kmh": 36.5}); -1 when the file is missing, stale (over 3 s)
 * or not a speed */
static double read_speed_json(const char *path)
{
    struct stat st;
    if (stat(path, &st) != 0 || st.st_size > 256 || std::labs((long)(time(nullptr) - st.st_mtime)) > 3)
        return -1;
    FILE *f = std::fopen(path, "r");
    if (!f)
        return -1;
    char b[260] = {0};
    const size_t n = std::fread(b, 1, sizeof b - 1, f);
    std::fclose(f);
    b[n] = 0;
    const char *k = std::strstr(b, "\"kmh\"");
    if (!k || !(k = std::strchr(k, ':')))
        return -1;
    const double v = std::atof(k + 1);
    return v >= 0 && v < 400 ? v : -1;
}

/* BCS NAV: the Waze card's reading as our card's manoeuvre */
static Maneuver maneuver_from_card(const Reading &r, const std::string &arrival, const std::string &remaining,
                                   const std::string &dist_left, bool keep_left)
{
    static const struct { const char *label; Maneuver::Kind kind; } kinds[] = {
        {"straight", Maneuver::Straight},       {"slight_left", Maneuver::SlightLeft}, {"left", Maneuver::Left},
        {"sharp_left", Maneuver::SharpLeft},    {"slight_right", Maneuver::SlightRight}, {"right", Maneuver::Right},
        {"sharp_right", Maneuver::SharpRight},  {"uturn_left", Maneuver::UTurn},      {"uturn_right", Maneuver::UTurnRight},
        {"arrive", Maneuver::Arrive}};   /* 1.8.5 */
    Maneuver m;
    m.kind = Maneuver::Other;
    for (const auto &k : kinds)
        if (r.maneuver == k.label) m.kind = k.kind;
    if (r.roundabout) {   /* 1.2.1: Waze's roundabout: its exit and number, clockwise where traffic keeps left */
        m.kind = Maneuver::Roundabout;
        m.exit_deg = r.exit_by_number ? 999 : r.exit_deg;   /* 1.8.24: the ring with Waze's number, no arm */
        m.exit_no = r.exit_no;
        m.clockwise = keep_left;
    }
    m.distance = r.distance;
    m.road = r.street;
    if (m.kind == Maneuver::Arrive)   /* 1.8.6: in words too */
        m.road = r.street.empty() ? "Destination" : "Destination: " + r.street;
    m.arrival = arrival;
    m.remaining = arrival.empty() ? "" : remaining;
    m.dist_left = arrival.empty() ? "" : dist_left;
    return m;
}

int serve(Config cfg)
{
    if (cfg.has("log_file"))
        log_to_file(cfg.str("log_file"), log_file_cap(cfg.num("log_file_kb")), "bcs-nav-map", WOC_VERSION);
    if (access(kUnreadLocalConf, F_OK) == 0)
        log_info("%s is not read: the shipped settings, the app's and the opt-in ones apply", kUnreadLocalConf);
    load_map_state(&cfg, cfg.str("map_state_file"));
    load_features(&cfg, cfg.str("features_file"));
    VideoConfig vc;
    vc.fifo_path = cfg.str("fifo_path");
    vc.carplay_group = cfg.str("carplay_group");
    vc.udp_port = (uint16_t)cfg.num("udp_port");
    vc.avb_stream = cfg.str("avb_stream");
    vc.drm_device = cfg.str("drm_device");
    if (!cfg.size("tex_size", &vc.tex_width, &vc.tex_height)) {
        log_error("tex_size must be WxH");
        return 1;
    }
    if (const char *e = texture_size_error(vc.tex_width, vc.tex_height)) {
        log_error("tex_size %ux%u: %s", vc.tex_width, vc.tex_height, e);
        return 1;
    }
    if (const char *why = parse_source_crop(cfg.str("src_crop"), &vc.src_crop))
        log_warn("src_crop = %s is ignored: %s; the whole picture is the map", cfg.str("src_crop").c_str(), why);
    struct Range { const char *key; long lo, hi; } ranges[] = {
        {"dirty_threshold", 0, 64}, {"dirty_settle_ms", 0, 3600000}, {"tex_level_bits", 0, 3},
        {"target_fps", 0, 60},      {"picture_fps", 0, 60},          {"pan_blocks", 0, 1},
        {"stall_ms", 1000, 600000},
        {"cluster", 0, 1},          {"hud", 0, 1},                   {"hud_fps", 1, 30},
        {"hud_width_pct", 0, 100},  {"hud_offset_x", -800, 800},     {"hud_offset_y", -800, 800},
        {"hud_scale_down", 0, 1},   {"hud_round_corners", 0, 1},     {"hud_black_background", 0, 1},
        {"hud_keep_shown", 0, 1},
        {"freeze_ms", 0, 600000},   {"freeze_min_fps", 1, 60},       {"alt_screen_port", 0, 65535},
        {"idle_ms", 1000, 600000},  {"blank_ms", 1000, 600000},
        {"alt_screen_uid", 0, 4294967294L}, {"gpu_copy", 0, 1},   {"hosted_vpp_scale", 0, 1},
        {"always_packed", 0, 1},     {"map_updates", 0, 1}};
    for (const Range &r : ranges)
        if (cfg.num(r.key) < r.lo || cfg.num(r.key) > r.hi) {
            log_error("%s must be from %ld to %ld", r.key, r.lo, r.hi);
            return 1;
        }
    vc.tex_level_bits = (uint32_t)cfg.num("tex_level_bits");
    vc.gpu_copy = cfg.num("gpu_copy") == 1;
    vc.stall_ms = (int)cfg.num("stall_ms");
    vc.picture_fps = (unsigned)cfg.num("picture_fps");
    if (vc.picture_fps) {
        /* At least as many pictures as the cluster, the HUD (the app turns it
         * on at run time) and the freeze watch take. */
        const struct { const char *key; unsigned fps; } floors[] = {
            {"target_fps", (unsigned)cfg.num("target_fps")},
            {"hud_fps", (unsigned)cfg.num("hud_fps")},
            {"freeze_min_fps", cfg.num("freeze_ms") ? (unsigned)cfg.num("freeze_min_fps") : 0u}};
        for (const auto &f : floors)
            if (vc.picture_fps < f.fps) {
                log_warn("picture_fps %u is below %s %u: %u instead", vc.picture_fps, f.key, f.fps, f.fps);
                vc.picture_fps = f.fps;
            }
        log_info("waze: pictures at most %u a second (picture_fps); the frames between are decoded without one", vc.picture_fps);
    }
    /* While another app's layer holds the map's rate (others_fps), the
     * pictures follow it, never below what the HUD and the freeze watch
     * take (picture_rate). */
    const unsigned target_fps = (unsigned)cfg.num("target_fps");
    const unsigned picture_floor = std::max((unsigned)cfg.num("hud_fps"),
                                            cfg.num("freeze_ms") ? (unsigned)cfg.num("freeze_min_fps") : 0u);
    unsigned fps_cap = 0;
    vc.freeze.ms = (unsigned)cfg.num("freeze_ms");
    vc.freeze.min_fps = (unsigned)cfg.num("freeze_min_fps");
    vc.freeze.blank_ms = (unsigned)cfg.num("blank_ms");

    FeedConfig fc;
    fc.socket = cfg.str("render_socket");
    if (const char *why = parse_map_rect(cfg.str("map_rect"), &fc.rect))
        log_warn("map_rect = %s is ignored: %s; the map area instead", cfg.str("map_rect").c_str(), why);
    fc.hud_width_pct = (unsigned)cfg.num("hud_width_pct");
    if (fc.hud_width_pct && fc.hud_width_pct < 20) {
        log_warn("hud_width_pct %u: 0 or 20-100; the default box instead", fc.hud_width_pct);
        fc.hud_width_pct = 0;
    }
    fc.hud_offset_x = (int)cfg.num("hud_offset_x");
    fc.hud_offset_y = (int)cfg.num("hud_offset_y");
    fc.hud_keep_shown = cfg.num("hud_keep_shown") != 0;
    fc.scale_down = cfg.num("hud_scale_down") != 0;
    fc.hud_round_corners = cfg.num("hud_round_corners") != 0;
    fc.hud_black_background = cfg.num("hud_black_background") != 0;
    fc.vpp_scale = cfg.num("hosted_vpp_scale") == 1;
    if (fc.vpp_scale)
        log_info("hosted_vpp_scale: a host's part of the map is cropped and scaled by VPP, on the GPU");
    fc.always_packed = cfg.num("always_packed") == 1;
    if (fc.always_packed)
        log_info("always_packed: every update of the cluster map as packed 4x4 blocks");
    fc.scaled_level_bits = vc.tex_level_bits;
    fc.video.w = vc.tex_width;
    fc.video.h = vc.tex_height;
    fc.video.fps = (unsigned)cfg.num("target_fps");
    fc.video.level_bits = 0;   /* rounded in the decoder's packing (video_producer.h) */
    fc.video.dirty_threshold = (unsigned)cfg.num("dirty_threshold");
    fc.video.settle_ms = (unsigned)cfg.num("dirty_settle_ms");
    fc.video.map_updates = cfg.num("map_updates") == 1;
    fc.video.pan_blocks = cfg.num("pan_blocks") == 1 && vc.tex_height % 4 == 0;
    /* The layer's visibility follows the stream (set_stream); the renderer's
     * stall takes it down if the stream's connection outlives its frames. */
    fc.video.stall_ms = (unsigned)cfg.num("idle_ms");

    /* BCS NAV 1.2.0: Waze's next turn read from the CarPlay card on the centre screen and passed to the
     * navigation (ProjectedModeGuiding, by the bcs-nav-map-hudguide service), so BMW's HUD and our turn card
     * have Waze's turns as they have Apple Maps' and Google Maps'. From JustAnotherPU's waze-hud
     * (hud_arrows.h, README.md "Waze turns"); only its native backend and the card reader are used here. */
    HudConfig hc;
    std::string hud_mode = cfg.str("hud_mode");
    bool hud_bad = false;  /* a bad Waze setting turns Waze turns off; the map still runs */
    if (!parse_rect(cfg.str("hud_icon_rect"), &hc.icon) || !parse_rect(cfg.str("hud_dist_rect"), &hc.dist) ||
        !parse_rect(cfg.str("hud_roi"), &hc.roi)) {
        log_error("hud_icon_rect, hud_dist_rect and hud_roi must be WxH+X+Y");
        hud_bad = true;
    }
    if (hud_mode != "arrows" && hud_mode != "off") {
        log_error("hud_mode must be arrows or off");
        hud_bad = true;
    }
    hc.reader = cfg.str("hud_reader");
    if (hc.reader != "card" && hc.reader != "map" && hc.reader != "banner") {
        log_error("hud_reader must be card, map or banner");
        hud_bad = true;
    }
    hc.map.car_x = (unsigned)cfg.num("hud_car_x");
    hc.map.car_y = (unsigned)cfg.num("hud_car_y");
    hc.map.min_luma = (unsigned)cfg.num("hud_min_luma");
    hc.card = cfg.num("hud_card") == 1;
    if (hc.reader == "card" && !hc.card) {
        log_error("hud_reader = card needs hud_card = 1");
        hud_bad = true;
    }
    if (!parse_rect(cfg.str("hud_card_icon_rect"), &hc.card_cfg.icon) ||
        !parse_rect(cfg.str("hud_card_dist_rect"), &hc.card_cfg.dist) ||
        !parse_rect(cfg.str("hud_card_plain_rect"), &hc.card_cfg.plain) ||
        !parse_rect(cfg.str("hud_card_street_rect"), &hc.card_cfg.street) || !parse_rect(cfg.str("hud_card_roi"), &hc.card_roi)) {
        log_error("hud_card_icon_rect, hud_card_dist_rect, hud_card_plain_rect, hud_card_street_rect and hud_card_roi must be WxH+X+Y");
        hud_bad = true;
    }
    {   /* the grabber converts only what the card reader and its dumps read */
        unsigned x0 = ~0u, y0 = ~0u, x1 = 0, y1 = 0;
        for (const Rect &r : {hc.card_cfg.icon, hc.card_cfg.dist, hc.card_cfg.plain, hc.card_cfg.street, hc.card_roi}) {
            x0 = std::min(x0, r.x), y0 = std::min(y0, r.y);
            x1 = std::max(x1, r.x + r.w), y1 = std::max(y1, r.y + r.h);
        }
        (void)x0, (void)y0, (void)x1, (void)y1;
        /* BCS NAV: the card is found along the screen's top (left- or right-hand drive, hud_maparrow.h
         * locate_card) and Waze's arrival box under it (1.2.1: 1.2.0 converted only the top 260 rows, so the
         * arrival box, lower down, was never read): the whole screen's luma, 4 times a second */
        hc.grab.crop_x = 0, hc.grab.crop_y = 0, hc.grab.crop_w = hc.grab.w, hc.grab.crop_h = hc.grab.h;
        hc.grab.fifo = "/run/bcs-nav-map/screen.fifo";
    }
    struct HudRange { const char *key; long lo, hi; } hud_ranges[] = {
        {"hud_min_score", 1, 100}, {"hud_sample_ms", 200, 5000}, {"hud_stable", 1, 10},
        {"hud_dump_max", 0, 10000}, {"hud_builtin_icons", 0, 1},
        {"hud_car_x", 0, 4096}, {"hud_car_y", 0, 4096}, {"hud_min_luma", 128, 255}, {"hud_card", 0, 1},
        {"hud_route_ymin", 0, 255}, {"hud_route_min_px", 1, 100000}, {"hud_bg_hold_s", 0, 3600},
        {"hud_route_bright_ymin", 0, 255}, {"hud_geo_car_x", 0, 4096}, {"hud_geo_car_y", 0, 4096}, {"hud_geo_next", 0, 1}};
    for (const HudRange &r : hud_ranges)
        if (cfg.num(r.key) < r.lo || cfg.num(r.key) > r.hi) {
            log_error("%s must be from %ld to %ld", r.key, r.lo, r.hi);
            hud_bad = true;
        }
    hc.templates_dir = cfg.str("hud_templates");
    hc.builtin_icons = cfg.num("hud_builtin_icons") == 1;
    hc.min_score = cfg.num("hud_min_score") / 100.0f;
    hc.sample_ms = (unsigned)cfg.num("hud_sample_ms");
    hc.stable = (unsigned)cfg.num("hud_stable");
    hc.dump_flag = cfg.str("hud_dump_flag");
    hc.dump_dir = cfg.str("hud_dump_dir");
    hc.dump_max = (unsigned)cfg.num("hud_dump_max");
    if (!cfg.str("hud_route_uv").empty() && !parse_route_uv(cfg.str("hud_route_uv"), &hc.route)) {
        log_error("hud_route_uv must be umin,umax,vmin,vmax (0-255, min <= max) or empty");
        hud_bad = true;
    }
    hc.route.ymin = (int)cfg.num("hud_route_ymin");
    hc.route.min_px = (unsigned)cfg.num("hud_route_min_px");
    hc.geo.ahead = RouteBounds();
    if ((!cfg.str("hud_geo_uv").empty() && !parse_route_uv(cfg.str("hud_geo_uv"), &hc.geo.ahead)) ||
        !parse_route_uv(cfg.str("hud_label_uv"), &hc.geo.label)) {
        log_error("hud_geo_uv (or empty) and hud_label_uv must be umin,umax,vmin,vmax (0-255, min <= max)");
        hud_bad = true;
    }
    hc.geo.ahead.ymin = (int)cfg.num("hud_route_bright_ymin");
    hc.geo.car_x = (unsigned)cfg.num("hud_geo_car_x");
    hc.geo.car_y = (unsigned)cfg.num("hud_geo_car_y");
    /* BCS NAV 1.3.0: these were measured on a 1088x480 frame; the stream is Cockpit+'s 1632x720 with its safe area
     * 560x500+536+110, where iOS keeps the car: x scaled (the middle stays the middle), y into the safe area's rows */
    if (vc.tex_width == 1632 && vc.tex_height == 720) {
        auto sx = [](unsigned x) { return (unsigned)((x * 3u + 1u) / 2u); };
        auto sy = [](unsigned y) { return 110u + (unsigned)((y * 500u + 240u) / 480u); };
        hc.map.car_x = sx(hc.map.car_x), hc.map.car_y = sy(hc.map.car_y);
        hc.geo.car_x = sx(hc.geo.car_x), hc.geo.car_y = sy(hc.geo.car_y);
        hc.route.min_px = (hc.route.min_px * 3u + 1u) / 2u;
        hc.roi.x = sx(hc.roi.x), hc.roi.w = sx(hc.roi.w), hc.roi.y = sy(hc.roi.y) - 110u, hc.roi.h = std::min(720u, (hc.roi.h * 3u + 1u) / 2u);
    }

    if (hud_bad) {
        log_warn("Waze turns off: a hud_ setting above is wrong; the map runs without them");
        hud_mode = "off";
    }

    sigset_t sigs;
    sigemptyset(&sigs);
    sigaddset(&sigs, SIGINT);
    sigaddset(&sigs, SIGTERM);
    pthread_sigmask(SIG_BLOCK, &sigs, nullptr);
    int sig_fd = signalfd(-1, &sigs, SFD_CLOEXEC);
    if (sig_fd < 0) { log_error("signalfd: %s", strerror(errno)); return 1; }

    GuideSetting guide(cfg.str("hide_bmw_guidance"), cfg.str("state_file"));
    fc.guide_hold = guide.hide();

    std::string err;
    VideoProducer producer(vc);
    MapFeeds feed(fc, cfg.num("cluster") == 1, cfg.num("hud") == 1, (unsigned)cfg.num("hud_fps"));
    TurnCardSetting card(cfg.str("turn_card"), cfg.str("turn_card_state_file"));
    feed.set_turn_card(card.mode() != TurnCardSetting::Off, card.mode() == TurnCardSetting::Top);
    feed.set_draw_card(cfg.num("turn_card_draw") != 0);   /* BCS NAV 1.3.2 */
    Server server(&feed, &guide, &card);
    const bool to_bmw = cfg.num("hud_bmw") == 1;
    if (!to_bmw)
        unlink("/run/bcs-nav-map/hud.json");   /* 1.8.15: a running hudguide takes back what it sent (stale after 3 s) */
    HudArrows waze(hc, std::unique_ptr<HudBackend>(new NativeGuidanceHud(to_bmw ? "/run/bcs-nav-map/hud.json" : "")));
    Control control(&server);
    server.set_control(&control);
    if (!control.listen(cfg.str("socket_path"), (unsigned)std::strtoul(cfg.str("socket_mode").c_str(), nullptr, 8),
                        cfg.str("socket_group"), &err)) {
        log_error("%s", err.c_str());
        return 1;
    }
    /* The navigation's manoeuvres, read once the turn card is on (the
     * loop starts it; after the signal mask: vsomeip's threads leave SIGINT
     * and SIGTERM to sig_fd), and kept from then on. */
    GuidanceLink guidance;
    guidance.set_hook_socket(cfg.str("guidance_socket"));
    bool guided = false, guidance_tried = cfg.num("guidance") != 1;
    if (guidance_tried)
        log_info("guidance: off; the turn card shows the app's example only");

    std::vector<uint8_t> frame;
    StatusLog status_log;
    int64_t last_status_write = -1;
    int64_t last_status_report = -1;
    uint32_t errs_logged = 0;
    int64_t errs_logged_ms = -60000;
    const AltScreen alt((uint16_t)cfg.num("alt_screen_port"), (uint32_t)cfg.num("alt_screen_uid"));
    StreamLiveness liveness(vc.stall_ms);
    std::string last_detail;
    std::string status;
    std::string last_status_json;
    std::string last_probe_txt;
    bool active = true;
    bool last_active = true;
    bool last_live = false;
    bool last_frozen = false;
    bool last_stream_lost = false;
    Picture last_picture = Picture::None;
    AltScreen::State alt_state = AltScreen::Unknown;
    int64_t alt_read_ms = 0;
    bool map_aa = false;   /* the map is Android Auto's, as far as can be told */
    Maneuver card_file_m;   /* BCS NAV: card.json as last written */
    int64_t waze_sampled_ms = -1000000;
    std::vector<uint8_t> whole;   /* 1.3.0: full size's band put back in a whole frame, for the map's arrow */
    Maneuver guided_m, waze_m;   /* BCS NAV: the route box's last, and the Waze card's as shown */
    bcs::WazeHold<Reading> waze_hold;
    bcs::CardGate waze_gate;   /* 1.8.34 */
    const bool stream_log = cfg.num("carplay_stream_log") != 0;
    std::map<uint16_t, uint64_t> streams;
    int64_t streams_ms = -1000000;
    EtaReading waze_eta;
    double car_kmh = -1;
    int64_t speed_read_ms = -1000000;
    const int hud_hold_s = (int)cfg.num("hud_bg_hold_s");
    bcs::EtaCountdown<Maneuver> eta_count;   /* 1.8.25 */
    Maneuver guided_shown;
    Maneuver guided_raw;       /* as the guidance gave it */
    std::string screen_left;   /* 1.8.28: the distance left read off the arrival box, when the phone's guidance gives none */
    /* the phone's guidance with what only the centre screen has while its card shows there: the lanes, the exit's sign */
    auto dressed = [&]() {
        Maneuver d = guided_shown;
        if (d.kind == Maneuver::None || !guidance.on_hook() || waze.shown().maneuver.empty()) return d;
        if (waze.lanes_w() && waze.lanes().size() == (size_t)waze.lanes_w() * kLaneRows) d.lanes = waze.lanes(), d.lanes_w = waze.lanes_w();
        d.toward = waze.toward();
        return d;
    };
    Maneuver dressed_shown;
    int64_t eta_count_ms = 0;
    bcs::WazeTrip<EtaReading> waze_trip;   /* 1.8.24: the arrival line kept while CarPlay is hidden */
    const int trip_max_min = (int)cfg.num("hud_trip_max_min");
    bool waze_stream_ok = false;
    bool trip_logged = false;
    bool waze_owns = false;   /* BCS NAV: the last whole frame the Waze reader had */
    std::string guidance_err = cfg.num("guidance") != 1 ? "guidance = 0 in the conf" : "";
    int64_t card_file_ms = -1000000;
    unsigned long long card_file_seq = 0;
    std::vector<pollfd> p;
    p.reserve(8);
    for (;;) {
        if (!guidance_tried && card.mode() != TurnCardSetting::Off) {
            guidance_tried = true;
            guided = guidance.start(&err);
            if (!guided) {
                log_warn("guidance: %s; the turn card shows the app's example only", err.c_str());
                guidance_err = err;
            }
        }
        p.clear();
        p.push_back(pollfd{sig_fd, POLLIN, 0});
        p.push_back(pollfd{control.listen_fd(), POLLIN, 0});
        p.push_back(pollfd{control.owner_fd(), POLLIN, 0});
        p.push_back(pollfd{producer.ready_fd(), POLLIN, 0});
        const size_t feed_fds_from = feed.poll_fds(&p);   /* each target's renderer socket and scale-worker wakeup fd */
        if (guided)
            p.push_back(pollfd{guidance.fd(), POLLIN, 0});   /* a new manoeuvre */
        if (guided && guidance.hook_fd() >= 0)
            p.push_back(pollfd{guidance.hook_fd(), POLLIN, 0});   /* the phone's own guidance */
        /* A decoded frame wakes it (the producer's ready fd), and so do the
         * renderer's socket and each scale worker's eventfd; otherwise poll
         * every 250 ms while active or disconnected, and every 1000 ms while
         * idle and connected. */
        int64_t wake = feed.wake_in_ms(now_ms());
        const int64_t beat_wake = feed.wake_beat_ms(now_ms());   /* BCS NAV: the card's heartbeat */
        if (beat_wake >= 0 && (wake < 0 || beat_wake < wake))
            wake = beat_wake;
        const int base_poll = (!active && feed.connected()) ? 1000 : 250;
        int n = poll(p.data(), p.size(), wake >= 0 && wake < base_poll ? (int)wake : base_poll);
        if (n < 0 && errno != EINTR)
            break;
        if (p[0].revents & POLLIN)
            break;
        bool control_ev = false;
        if (control.owner_fd() >= 0 && (p[2].revents & (POLLIN | POLLHUP | POLLERR))) {
            control.on_owner_readable();
            control_ev = true;
        }
        if (p[1].revents & POLLIN) {
            control.on_listen_readable();
            control_ev = true;
        }
        Maneuver next;
        /* 1.8.28: Google Maps without a distance left: the arrival box's, counted down like the navigation's own */
        if (hud_mode == "arrows" && !waze.shown().maneuver.empty() && !waze.eta().dist_left.empty()) screen_left = waze.eta().dist_left;
        const bool took = guided && guidance.take(&next);   /* each pass: it also subscribes once due */
        if (took) guided_raw = next;
        if (guided_raw.kind == Maneuver::None || !guidance.on_hook()) screen_left.clear();
        next = guided_raw;
        if (next.kind != Maneuver::None && next.dist_left.empty()) next.dist_left = screen_left;
        if (took || next.dist_left != guided_m.dist_left) {
            guided_m = next;
            guided_shown = eta_count.out(guided_m, now_ms(), car_kmh);
            if (!waze_owns)
                server.set_guided(dressed_shown = dressed());
        } else if (guided_m.kind != Maneuver::None && !(guided_m.arrival.empty() && guided_m.remaining.empty() && guided_m.dist_left.empty()) && now_ms() - eta_count_ms >= 1000) {
            /* 1.8.25: the navigation's arrival line counted between its updates (waze_trip.h EtaCountdown) */
            eta_count_ms = now_ms();
            const Maneuver c = eta_count.out(guided_m, eta_count_ms, car_kmh);
            if (c != guided_shown) {
                guided_shown = c;
                if (!waze_owns)
                    server.set_guided(dressed_shown = dressed());
            }
        }
        /* BCS NAV: Waze sends CarPlay no guidance; its card read off the centre screen (hud_arrows.h) is our
         * card's manoeuvre while it shows, unless the phone's own guidance (Apple Maps, Google Maps) is on.
         * Its arrival box gives the ETA. */
        {
            /* 1.2.1: the turn held, counted down by the car's speed, while CarPlay is off the centre screen
             * (waze_hold.h); the arrival box's last reading kept with it */
            const int64_t hold_now = now_ms();
            if (hold_now - speed_read_ms >= 1000) {
                speed_read_ms = hold_now;
                car_kmh = read_speed_json("/run/bcs-nav-map/speed.json");
            }
            Reading live = hud_mode == "arrows" ? waze.shown() : Reading();
            /* 1.8.34: only a card that is surely Waze's (waze_hold.h CardGate) */
            if (!waze_gate.open(!live.maneuver.empty(), bcs::distance_metres(live.distance) >= 0 || !waze.eta().arrival.empty(), hold_now))
                live = Reading();
            const Reading wr_held = waze_hold.out(live, hold_now, car_kmh, hud_hold_s, hud_mode == "arrows" ? waze.map_hint() : std::string());
            /* 1.2.2: does the phone keep sending the centre screen's picture with CarPlay hidden? (carplay_streams.h) */
            if (stream_log && hold_now - streams_ms >= 10000) {
                const std::map<uint16_t, uint64_t> c = bcs::carplay_streams((uint32_t)cfg.num("alt_screen_uid"));
                if (!c.empty() && !streams.empty())
                    log_info("carplay streams: %s; Waze card %s", bcs::stream_rates(streams, c, hold_now - streams_ms).c_str(),
                             !live.maneuver.empty() ? "on the screen" : waze_hold.held() ? "gone (held)" : waze_hold.from_map() ? "gone (the map's arrow)" : "none");
                streams = c, streams_ms = hold_now;
            }
            /* 1.8.24: the arrival line for the whole route, counted down while CarPlay is hidden (waze_trip.h);
             * with no turn known meanwhile, "Follow the route" carries it */
            waze_trip.update(!live.maneuver.empty() ? waze.eta() : EtaReading(), !live.maneuver.empty(), waze_stream_ok,
                             hold_now, car_kmh, waze.route(hold_now), live.maneuver == "arrive", hud_mode == "arrows" ? trip_max_min : 0);
            if (trip_max_min > 0)
                waze_eta = waze_trip.eta(hold_now);
            else if (!live.maneuver.empty() && !waze.eta().arrival.empty())   /* hud_trip_max_min = 0: as up to 1.8.23 */
                waze_eta = waze.eta();
            else if (wr_held.maneuver.empty())
                waze_eta = EtaReading();
            Reading wr = wr_held;
            if (wr.maneuver.empty() && live.maneuver.empty() && waze_trip.on())
                wr = waze_trip.follow<Reading>();
            if (waze_trip.on() != trip_logged) {
                trip_logged = waze_trip.on();
                log_info("hud: Waze's arrival line %s", trip_logged ? "kept (CarPlay may be hidden)" : "ended");
            }
            if (!wr.maneuver.empty() && !(guided && guidance.on_hook())) {
                Maneuver m = maneuver_from_card(wr, waze_eta.arrival, waze_eta.remaining, waze_eta.dist_left, waze.card_on_right());
                if (!live.maneuver.empty() && waze.lanes_w() && waze.lanes().size() == (size_t)waze.lanes_w() * kLaneRows)
                    m.lanes = waze.lanes(), m.lanes_w = waze.lanes_w();   /* 1.8.19: only while the card shows (not held) */
                if (!live.maneuver.empty()) m.toward = waze.toward();   /* 1.8.28 */
                if (!waze_owns || m != waze_m) {
                    waze_m = m;
                    server.set_guided(m);
                }
                waze_owns = true;
            } else if (waze_owns) {
                waze_owns = false;
                waze_m = Maneuver();
                server.set_guided(dressed_shown = dressed());   /* back to the route box's (none when it has none) */
            } else {   /* 1.8.28: the lanes came or went */
                const Maneuver d = dressed();
                if (d != dressed_shown) server.set_guided(dressed_shown = d);
            }
        }
        const int64_t now = now_ms();
        server.tick(now);
        feed.beat(now);
        /* BCS NAV: the shown manoeuvre for bcs-nav-d (the HUD card, the full-size card and ETA strip), on each
         * change and every 5 s (bcs_card_file.h) */
        if (feed.maneuver() != card_file_m || now - card_file_ms >= 5000) {
            card_file_m = feed.maneuver();
            card_file_ms = now;
            write_sibling_file(cfg.str("fifo_path"), "card.json",
                               bcs_card_json(card_file_m, ++card_file_seq, guided ? guidance.guiding() : 0,
                                             guided ? guidance.provider() : -1));
        }
        uint64_t id = 0;
        bool same = false;
        OutputPart part;
        if (producer.take(&frame, &id, &same, &part)) {
            /* BCS NAV: the Waze card is read (from the centre screen) as the frames come; the frame itself only
             * for the map's own arrow and route, when it is the whole tex_size atlas */
            if (!part.set() && frame.size() >= (size_t)vc.tex_width * vc.tex_height) {
                waze.sample(frame.data(), vc.tex_width, vc.tex_height, now);
                waze_sampled_ms = now;
            } else if (part.set() && part.dw == part.w && part.dh == part.h && part.x == 0 && part.w == vc.tex_width &&
                       part.y + part.h <= vc.tex_height && now - waze_sampled_ms >= (int64_t)hc.sample_ms &&
                       frame.size() >= (size_t)part.w * part.h * 3 / 2) {
                /* 1.3.0: full size sends the stream's band (Cockpit+'s rows 76-616), 1:1: put back at its rows in one
                 * kept I420 frame (zeros round it), so the map's arrow and route are read in full size too; only when
                 * a sample is due */
                const size_t W = vc.tex_width, H = vc.tex_height, pw = part.w, ph = part.h;
                if (whole.size() != W * H * 3 / 2) whole.assign(W * H * 3 / 2, 0);
                std::memcpy(&whole[W * part.y], frame.data(), pw * ph);
                const size_t cw = W / 2, cy = part.y / 2, ch = ph / 2;
                for (int plane = 0; plane < 2; plane++)
                    std::memcpy(&whole[W * H + plane * cw * (H / 2) + cw * cy], frame.data() + pw * ph + plane * (pw / 2) * ch, cw * ch);
                waze.sample(whole.data(), vc.tex_width, vc.tex_height, now);
                waze_sampled_ms = now;
            }
            if (same)
                feed.repeat(id, now);
            else if (part.set())
                feed.offer_part(&frame, id, part, now);
            else
                feed.offer(&frame, id, now);
        }
        if (now - alt_read_ms >= 1000) {
            const AltScreen::State s = cfg.num("alt_screen_port") ? alt.read() : AltScreen::Unknown;
            if (s != alt_state)
                log_info("CarPlay's alternate-screen connection: %s",
                         s == AltScreen::Connected ? "connected" : s == AltScreen::Absent ? "absent" : "not readable");
            alt_state = s;
            alt_read_ms = now;
        }
        const bool live = liveness.live(alt_state, producer.last_frame_ms(), now);
        /* Whose map it is: the phone whose guidance the navigation shows
         * (guidingProvider: 1 CarPlay, 2 Android Auto); while none or not
         * known, Android Auto's while its stream is the 1280x720 that
         * aapd_conf.js plans and CarPlay's alternate screen is not
         * connected, CarPlay's otherwise. Without a saved choice the card
         * follows it (turn_card_setting.h). */
        const int provider = guided ? guidance.provider() : -1;
        uint32_t seq_w = 0, seq_h = 0;
        if (provider > 0)
            map_aa = provider == 2;
        else if (producer.sequence(&seq_w, &seq_h))
            map_aa = alt_state != AltScreen::Connected && seq_w == 1280 && seq_h == 720;
        if (card.set_android_auto(map_aa)) {
            log_info("turn card: %s, the map %s's and no choice saved", card.name(), map_aa ? "Android Auto" : "CarPlay");
            feed.set_turn_card(card.mode() != TurnCardSetting::Off, card.mode() == TurnCardSetting::Top);
        }
        const VideoProducer::StreamState st = producer.update_live(live, now);
        producer.set_pictures(feed.wants_frames());
        feed.set_stream(live, st.frozen, st.picture);
        /* BCS NAV: Waze's card while CarPlay's cluster stream is live (its card is read off the centre screen,
         * hud_arrows.h); with no whole frame lately, the card alone, every hud_sample_ms */
        waze.set_stream(live && !st.frozen, now);
        waze_stream_ok = live;   /* 1.8.24: a frozen picture still has its route; a lost stream ends the trip */
        waze.set_active(hud_mode == "arrows" && live && !st.frozen, now);
        if (now - waze_sampled_ms >= (int64_t)hc.sample_ms)
            waze.sample(nullptr, 0, 0, now);
        waze.backend()->poll(now);
        feed.set_picture_coming(producer.picture_pending());
        const bool renderer_ev = feed.poll(now, p, feed_fds_from);
        if (feed.fps_cap() != fps_cap) {
            fps_cap = feed.fps_cap();
            const unsigned rate = picture_rate(vc.picture_fps, fps_cap, target_fps, picture_floor);
            char pictures[48] = "a picture for every frame";
            if (rate)
                std::snprintf(pictures, sizeof pictures, "pictures at most %u a second", rate);
            if (fps_cap)
                log_info("render: %s asks for the other videos' upload (others_fps): the map at most %u updates a "
                         "second, %s",
                         feed.fps_cap_app().c_str(), target_fps ? std::min(fps_cap, target_fps) : fps_cap, pictures);
            else
                log_info("render: the map back at %u updates a second, pictures as configured", target_fps);
        }
        producer.set_picture_fps(feed.unseen() ? kUnseenFps
                                               : picture_rate(vc.picture_fps, fps_cap, target_fps, picture_floor));
        if (fc.vpp_scale)
            producer.set_part(feed.part());
        producer.retry_sources(now);
        const bool stream_changed = live != last_live || st.frozen != last_frozen || st.picture != last_picture ||
                                    st.stream_lost != last_stream_lost;
        last_live = live;
        last_frozen = st.frozen;
        last_picture = st.picture;
        last_stream_lost = st.stream_lost;
        const bool status_write_due = last_status_write < 0 || now - last_status_write >= 1000;
        const bool status_due = last_status_report < 0 || now - last_status_report >= 500 ||
                                control_ev || renderer_ev || stream_changed || status_write_due;
        if (status_due) {
            const FeedStatus fs = feed.status(producer.decode_status(), producer.stream_reason());
            active = live || control.owner_fd() >= 0 || fs.state != "idle" ||
                     (fs.hud_state != "off" && fs.hud_state != "idle");
            /* BCS NAV: {"started":0|1,"error":"..","hook":0|1,"hook_msgs":N,"on_hook":0|1,"box":0|1,"box_msgs":N,
             * "guiding":-1|0|1,"provider":-1..,"nav_view":-1..,"card":"<kind or none>"} */
            const std::string ginfo = std::string("{\"started\":") + (guided ? "1" : "0") +
                ",\"error\":" + json_escape(guided ? std::string() : guidance_err) +
                ",\"hook\":" + (guidance.hook_open() ? "1" : "0") + ",\"hook_msgs\":" + std::to_string(guidance.hook_msgs()) +
                ",\"on_hook\":" + (guidance.on_hook() ? "1" : "0") + ",\"box\":" + (guidance.box_offered() ? "1" : "0") +
                ",\"box_msgs\":" + std::to_string(guidance.box_msgs()) + ",\"guiding\":" + std::to_string(guidance.guiding()) +
                ",\"provider\":" + std::to_string(guidance.provider()) + ",\"nav_view\":" + std::to_string(guidance.nav_view()) +
                ",\"card\":\"" + bcs_kind_name(feed.maneuver().kind) + "\"}";
            status = status_line(fs, card.name(),
                                 turn_card_blocked(guided && !guidance.on_hook() && card.mode() != TurnCardSetting::Off &&
                                                       feed.card_has_map(),
                                                   guidance.guiding(), guidance.nav_view()),
                                 ginfo);
            /* The frame rate changes the status every second; the log keeps
             * to its state, reason and target, so the app's last lines are not
             * all status. */
            if (status_log.due(fs, now))
                log_info("status %s", status.c_str());
            server.report(status);
            last_status_report = now;
        } else {
            server.report_logs();
        }
        if (status_write_due) {
            FrameTally::Minute m;
            StreamHealth::Minute sm;
            Backlog::Minute bm;
            FrameTiming::Minute tm;
            uint64_t overflows = 0;
            if (producer.minute(now, &m, &sm, &bm, &tm, &overflows)) {
                const unsigned paced = (unsigned)producer.take_paced();
                char paced_text[48] = "";
                if (vc.picture_fps || paced)
                    std::snprintf(paced_text, sizeof paced_text, ", %u without one for picture_fps", paced);
                log_info("waze: %u frames decoded in the last minute, %u without a picture to catch up%s, %u changed, "
                         "%u corrupted; the last picture is %s; %u losses (%u packets), %llu dropped by the receive "
                         "queue; packets waited %.1f ms on average, %lld ms at most",
                         m.frames + bm.skipped + paced, bm.skipped, paced_text, m.changed, sm.corrupted,
                         m.blank ? "blank" : "not blank",
                         sm.losses, sm.lost, (unsigned long long)overflows, bm.wait_us.mean() / 1000.0,
                         (long long)(bm.wait_us.max / 1000));
                log_info("waze: %s", FrameTiming::describe(tm).c_str());
            }
            producer.track_keyframe_wait(now);
            const std::string detail = producer.stream_detail();
            if (producer.stream_lost() && detail != last_detail)
                log_warn("waze: stream lost: %s", detail.c_str());
            const bool detail_changed = detail != last_detail;
            last_detail = detail;
            /* New decode errors, at most once a minute. */
            std::string last_err;
            const uint32_t errs = producer.decode_errors(&last_err);
            if (errs != errs_logged && now - errs_logged_ms >= 60000) {
                log_warn("waze: %u decode errors so far, the last: %s", errs, last_err.c_str());
                errs_logged = errs;
                errs_logged_ms = now;
            }
            const bool status_changed = status != last_status_json;
            if (status_changed) {
                write_sibling_file(cfg.str("fifo_path"), "status.json", status);
                last_status_json = status;
            }
            /* The framing probe and the renderer's own status (targets, the
             * map layer's writes, the upload cap), for the diagnostics. When
             * completely idle, skip the 1 s probe rebuild/rewrite and report
             * request once the idle snapshot is written. */
            if (active || last_active || status_changed || detail_changed || last_probe_txt.empty()) {
                const std::string probe_txt =
                    producer.probe_report() + "stream: " + (detail.empty() ? "whole" : detail) + "\n" + feed.report();
                if (probe_txt != last_probe_txt) {
                    write_sibling_file(cfg.str("fifo_path"), "probe.txt", probe_txt);
                    last_probe_txt = probe_txt;
                }
                if (active || last_probe_txt.empty())
                    feed.request_report();
            }
            last_active = active;
            last_status_write = now;
        }
    }
    log_info("stopped");
    return 0;
}

void usage()
{
    std::fprintf(stderr,
                 "usage: bcs-nav-map [-c FILE] [-s key=value]... [bench-pack I420_FILE]\n");
}

/* Times pan_blocks' packing (4:2:0 to RGB and the block fit) of each
 * tex_size I420 frame in the file on 1 to 4 threads, ten rounds each. */
int bench_pack(const Config &cfg, const char *path)
{
    uint32_t w = 0, h = 0;
    if (!cfg.size("tex_size", &w, &h) || texture_size_error(w, h) || h % 4) {
        std::fprintf(stderr, "bench-pack: tex_size must be a valid map size with a height that is a multiple of 4\n");
        return 2;
    }
    FILE *f = std::fopen(path, "rb");
    if (!f) { std::fprintf(stderr, "bench-pack: %s: %s\n", path, strerror(errno)); return 2; }
    const size_t frame = (size_t)w * h * 3 / 2;
    std::vector<uint8_t> i420(frame);
    std::vector<std::vector<uint8_t>> atlases;
    while (atlases.size() < 64 && std::fread(i420.data(), 1, frame, f) == frame) {
        std::vector<uint8_t> a((size_t)w * atlas_height(h));
        std::memcpy(a.data(), i420.data(), (size_t)w * h);
        const uint8_t *u = i420.data() + (size_t)w * h, *v = u + (size_t)w / 2 * (h / 2);
        for (uint32_t y = 0; y < h / 2; y++) {
            std::memcpy(&a[(size_t)(h + y) * w], u + (size_t)y * (w / 2), w / 2);
            std::memcpy(&a[(size_t)(h + y) * w + w / 2], v + (size_t)y * (w / 2), w / 2);
        }
        atlases.push_back(std::move(a));
    }
    std::fclose(f);
    if (atlases.empty()) { std::fprintf(stderr, "bench-pack: no whole %ux%u frame in %s\n", w, h, path); return 2; }
    std::vector<uint8_t> out(block_bytes(w, h));
    std::printf("bench-pack: %zu frames of %ux%u, %zu B packed each\n", atlases.size(), w, h, out.size());
    for (unsigned threads = 1; threads <= 4; threads++) {
        double sum = 0, worst = 0;
        int n = 0;
        for (int round = 0; round < 10; round++)
            for (const std::vector<uint8_t> &a : atlases) {
                const auto t0 = std::chrono::steady_clock::now();
                pack_blocks(a.data(), w, h, out.data(), threads);
                const double ms =
                    std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
                sum += ms;
                worst = std::max(worst, ms);
                n++;
            }
        std::printf("bench-pack: %u thread%s: %.2f ms mean, %.2f ms max\n", threads, threads > 1 ? "s" : "",
                    sum / n, worst);
    }
    return 0;
}

}  // namespace

int main(int argc, char **argv)
{
    cld::log_name = "bcs-nav-map";
    Config cfg;
    define_keys(&cfg);
    std::string err;
    int i = 1;
    for (; i < argc && argv[i][0] == '-'; i++) {
        bool has_arg = i + 1 < argc;
        if (!std::strcmp(argv[i], "-c") && has_arg) {
            if (!cfg.load(argv[++i], &err)) { std::fprintf(stderr, "bcs-nav-map: %s\n", err.c_str()); return 2; }
        } else if (!std::strcmp(argv[i], "-s") && has_arg) {
            if (!cfg.set_pair(argv[++i], &err)) { std::fprintf(stderr, "bcs-nav-map: %s\n", err.c_str()); return 2; }
        } else {
            usage();
            return 2;
        }
    }
    log_verbose = (int)cfg.num("verbose");
    signal(SIGPIPE, SIG_IGN);

    if (i == argc) {
        /* Before any source, decoder or renderer connection. The map needs
         * the iDrive 7 renderer, which links libvsomeip3. */
        std::string why = head_unit_refused();
        if (why.empty())
            why = head_unit_vsomeip3_refused();
        return why.empty() ? serve(cfg) : serve_refused(cfg, why);
    }
    if (i + 2 == argc && !std::strcmp(argv[i], "bench-pack"))
        return bench_pack(cfg, argv[i + 1]);
    usage();
    return 2;
}
