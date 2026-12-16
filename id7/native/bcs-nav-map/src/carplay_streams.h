/*
 * BCS NAV 1.2.2: how much CarPlay's screen streams carry, to learn whether the phone keeps sending the centre
 * screen's picture while CarPlay is off the screen (BMW's menus open). If it does, Waze's card could be read from
 * that picture in the background; if not, the hold (waze_hold.h) and the cluster map's arrow are what there is.
 *
 * Each screen stream is a TCP connection carplay's AirPlay receiver keeps (alt_screen.h: 6031 the cluster's). The
 * kernel's sock_diag (inet_diag) gives each established socket's owner and tcp_info, whose bytes_received counts
 * what came in: one netlink query of carplay's established TCP sockets (both families), no root needed, no data
 * read. Logged every 10 s while CarPlay is connected: each port's rate.
 *
 * Copyright (C) 2026 BCS Automotive Solutions. GPL-3.0-or-later (with the rest of bcs-nav-map).
 */
#ifndef BCS_CARPLAY_STREAMS_H
#define BCS_CARPLAY_STREAMS_H

#include <cstdint>
#include <map>
#include <string>

namespace bcs {

struct StreamCount {
    uint16_t port = 0;           /* the local (head unit's) port */
    uint64_t bytes_received = 0; /* tcp_info's; 0 when the kernel gives none */
};

/* carplay's (uid) established TCP sockets by local port (the largest count when a port has several); empty when
 * the query fails. */
std::map<uint16_t, uint64_t> carplay_streams(uint32_t uid);

/* "6030 1.21 MB/s, 6031 24 kB/s" from two counts taken dt_ms apart (ports in both; a count that went down, a new
 * connection: its own total) */
std::string stream_rates(const std::map<uint16_t, uint64_t> &before, const std::map<uint16_t, uint64_t> &now, int64_t dt_ms);

}  // namespace bcs

#endif
