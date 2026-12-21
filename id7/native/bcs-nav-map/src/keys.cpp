// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Robert Nisipeanu
#include "keys.h"

void define_keys(cld::Config *cfg)
{
    cfg->define("fifo_path", "/run/bcs-nav-map/alt.h264");
    cfg->define("carplay_group", "video");
    cfg->define("udp_port", "20557");
    cfg->define("avb_stream", "media_transport.avb_streaming.15");
    cfg->define("drm_device", "/dev/dri/renderD128");
    cfg->define("tex_size", "1632x720");   /* BCS NAV 1.3.0: Cockpit+'s full view stream */
    cfg->define("src_crop", "");
    cfg->define("map_rect", "");
    cfg->define("dirty_threshold", "8");
    cfg->define("dirty_settle_ms", "1000");
    cfg->define("stall_ms", "6000");
    cfg->define("idle_ms", "60000");
    cfg->define("freeze_ms", "10000");
    cfg->define("freeze_min_fps", "3");
    cfg->define("blank_ms", "10000");
    cfg->define("alt_screen_port", "6031");
    cfg->define("alt_screen_uid", "13002");
    cfg->define("target_fps", "30");
    cfg->define("picture_fps", "30");
    cfg->define("pan_blocks", "1");
    cfg->define("map_updates", "1");
    cfg->define("tex_level_bits", "2");
    cfg->define("gpu_copy", "1");
    cfg->define("hosted_vpp_scale", "0");
    cfg->define("always_packed", "0");
    cfg->define("hide_bmw_guidance", "1");
    cfg->define("turn_card", "top");
    cfg->define("turn_card_state_file", "/var/opt/bcs-nav-map/state/turn-card.state.conf");
    /* The turn card's manoeuvres from the navigation's route box
     * (guidance_link.h); 0: the app's example only. */
    cfg->define("guidance", "1");
    /* The phone's own guidance from libwocpatch's hooks (guidance_hook.h);
     * "": none. */
    cfg->define("guidance_socket", "/run/bcs-nav-map/guidance.sock");
    cfg->define("state_file", "/var/opt/bcs-nav-map/state/bcs-nav-map.state.conf");
    cfg->define("map_state_file", "/var/opt/bcs-nav-map/map.state.conf");
    cfg->define("features_file", "/var/opt/bcs-nav-map/features.conf");
    cfg->define("cluster", "1");
    cfg->define("hud", "0");
    cfg->define("hud_fps", "10");
    cfg->define("hud_width_pct", "0");
    cfg->define("hud_offset_x", "0");
    cfg->define("hud_offset_y", "0");
    cfg->define("hud_keep_shown", "0");
    cfg->define("hud_scale_down", "1");
    cfg->define("hud_round_corners", "1");
    cfg->define("hud_black_background", "1");
    /* Waze turns (BCS NAV 1.2.0, from waze-hud): the CarPlay card reader, hud_arrows.h */
    cfg->define("hud_mode", "arrows");
    cfg->define("hud_reader", "card");
    cfg->define("hud_card", "1");
    cfg->define("hud_card_icon_rect", "85x90+150+26");
    cfg->define("hud_card_dist_rect", "320x60+236+40");
    cfg->define("hud_card_plain_rect", "80x80+580+30");
    cfg->define("hud_card_street_rect", "510x60+150+114");
    cfg->define("hud_card_roi", "580x220+120+0");
    cfg->define("hud_car_x", "544");
    cfg->define("hud_car_y", "360");
    cfg->define("hud_min_luma", "235");
    cfg->define("hud_roi", "1088x480+0+0");
    cfg->define("hud_icon_rect", "88x88+294+80");
    cfg->define("hud_dist_rect", "200x56+390+96");
    /* BCS NAV 1.2.2: CarPlay's screen streams' rates in the log every 10 s (carplay_streams.h); 0 off */
    cfg->define("carplay_stream_log", "1");
    /* BCS NAV 1.3.2: 0: the card on the normal map is bcs-nav-d's (from card.json), not drawn here */
    cfg->define("turn_card_draw", "0");
    cfg->define("hud_templates", "/var/opt/bcs-nav-map/current/hud-templates");
    cfg->define("hud_builtin_icons", "0");
    cfg->define("hud_min_score", "60");
    cfg->define("hud_sample_ms", "250");
    cfg->define("hud_stable", "2");
    cfg->define("hud_dump_flag", "/tmp/bcs-nav-hud-dump");
    cfg->define("hud_dump_dir", "/tmp/bcs-nav-hud");
    cfg->define("hud_dump_max", "200");
    cfg->define("hud_bmw", "0");   /* 1.8.15 */
    cfg->define("hud_bg_hold_s", "600");  /* hudguide's: the reckoned turn's safety cap */
    cfg->define("hud_trip_max_min", "240");   /* 1.8.24: waze_trip.h */
    cfg->define("hud_route_uv", "");      /* unset: route -1, hudguide never reckons */
    cfg->define("hud_route_ymin", "0");
    cfg->define("hud_route_min_px", "40");
    cfg->define("hud_geo_uv", "152,190,28,90");   /* measured on the car's night frames, 2026-11-08 */
    cfg->define("hud_route_bright_ymin", "150");
    cfg->define("hud_label_uv", "156,168,76,90");
    cfg->define("hud_geo_car_x", "541");
    cfg->define("hud_geo_car_y", "250");
    cfg->define("hud_geo_next", "0");   /* read by hudguide.js only */
    cfg->define("render_socket", "/dev/shm/bcs-nav-render/render.sock");
    cfg->define("log_file", "/var/opt/bcs-nav-map/log/bcs-nav-map.log");
    cfg->define("log_file_kb", "512");
}
