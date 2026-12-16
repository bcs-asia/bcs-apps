// BCS NAV 1.2.2: CarPlay's screen streams' byte counts (carplay_streams.h)
#include "carplay_streams.h"

#include <cerrno>
#include <cstddef>
#include <cstdio>
#include <cstring>
#include <linux/inet_diag.h>
#include <linux/netlink.h>
#include <linux/rtnetlink.h>
#include <linux/sock_diag.h>
#include <linux/tcp.h>
#include <netinet/in.h>
#include <sys/socket.h>
#include <unistd.h>

namespace bcs {

static void query(int fd, uint8_t family, uint32_t uid, std::map<uint16_t, uint64_t> *out)
{
    struct {
        nlmsghdr nlh;
        inet_diag_req_v2 r;
    } req;
    std::memset(&req, 0, sizeof req);
    req.nlh.nlmsg_len = sizeof req;
    req.nlh.nlmsg_type = SOCK_DIAG_BY_FAMILY;
    req.nlh.nlmsg_flags = NLM_F_REQUEST | NLM_F_DUMP;
    req.r.sdiag_family = family;
    req.r.sdiag_protocol = IPPROTO_TCP;
    req.r.idiag_states = 1u << 1;   /* TCP_ESTABLISHED */
    req.r.idiag_ext = 1u << (INET_DIAG_INFO - 1);
    sockaddr_nl sa;
    std::memset(&sa, 0, sizeof sa);
    sa.nl_family = AF_NETLINK;
    if (sendto(fd, &req, sizeof req, 0, (sockaddr *)&sa, sizeof sa) < 0)
        return;
    alignas(nlmsghdr) char buf[16384];
    for (;;) {
        const ssize_t got = recv(fd, buf, sizeof buf, 0);
        if (got <= 0)
            return;
        int n = (int)got;
        for (nlmsghdr *h = (nlmsghdr *)buf; NLMSG_OK(h, n); h = NLMSG_NEXT(h, n)) {
            if (h->nlmsg_type == NLMSG_DONE || h->nlmsg_type == NLMSG_ERROR)
                return;
            const inet_diag_msg *m = (const inet_diag_msg *)NLMSG_DATA(h);
            if (m->idiag_uid != uid)
                continue;
            const uint16_t port = ntohs(m->id.idiag_sport);
            uint64_t bytes = 0;
            int len = (int)(h->nlmsg_len - NLMSG_LENGTH(sizeof *m));
            for (rtattr *a = (rtattr *)(m + 1); RTA_OK(a, len); a = RTA_NEXT(a, len)) {
                if (a->rta_type != INET_DIAG_INFO)
                    continue;
                const size_t at = offsetof(tcp_info, tcpi_bytes_received);
                if (RTA_PAYLOAD(a) >= at + sizeof(uint64_t))
                    std::memcpy(&bytes, (const char *)RTA_DATA(a) + at, sizeof bytes);
            }
            uint64_t &v = (*out)[port];
            if (bytes > v) v = bytes;
        }
    }
}

std::map<uint16_t, uint64_t> carplay_streams(uint32_t uid)
{
    std::map<uint16_t, uint64_t> out;
    const int fd = socket(AF_NETLINK, SOCK_DGRAM | SOCK_CLOEXEC, NETLINK_SOCK_DIAG);
    if (fd < 0)
        return out;
    timeval tv = {0, 200000};
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
    query(fd, AF_INET6, uid, &out);
    query(fd, AF_INET, uid, &out);
    close(fd);
    return out;
}

std::string stream_rates(const std::map<uint16_t, uint64_t> &before, const std::map<uint16_t, uint64_t> &now, int64_t dt_ms)
{
    std::string s;
    if (dt_ms <= 0)
        return s;
    for (const auto &p : now) {
        const auto b = before.find(p.first);
        const uint64_t got = b == before.end() || p.second < b->second ? p.second : p.second - b->second;
        const double rate = got * 1000.0 / dt_ms;
        char t[48];
        if (rate >= 1e6) std::snprintf(t, sizeof t, "%u %.2f MB/s", (unsigned)p.first, rate / 1e6);
        else std::snprintf(t, sizeof t, "%u %.0f kB/s", (unsigned)p.first, rate / 1e3);
        if (!s.empty()) s += ", ";
        s += t;
    }
    return s;
}

}  // namespace bcs
