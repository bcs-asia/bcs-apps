# bcs-nav-map: BCS's own copy of waze-on-cluster

BCS Automotive Solutions' fork of Robert Nisipeanu's `waze-on-cluster` (github.com/robertnisipeanu/idrive-apps, `native/waze-on-cluster`,
commit 2cafdd61153b2b285aa34c2ba6c79347f2b53926, 2026-12-13), kept and built in this repository so BCS can debug,
change and release it on its own. GPL-3.0-or-later (cluster-render's `include/`, `client/`, `kit/`, `js/` and
PROTOCOL.md: MPL-2.0); every original licence, copyright line and third-party notice is kept.

What BCS changed:
- Names: `cluster-render` → `bcs-nav-render`, `waze-on-cluster` → `bcs-nav-map` everywhere (ids, systemd
  units, sockets in /dev/shm and /run, /var/opt folders, logs), by `tools/fork_rename.py`.
- Never beside Robert's own tools, automatically: the BCS Store removes Maps on cluster (and the other
  map-on-cluster apps and their tools) when BCS NAV is installed, and bcs-nav-map's install step turns off whatever is
  still there (Maps on cluster's own deactivate puts CarPlay / Android Auto back, its and cluster-render's services are
  stopped and disabled). bcs-nav-render does not start while another cluster renderer runs.
- Tests: the earlier releases the patcher's tests upgrade from are Robert's releases renamed
  (`tools/fork_history.py`, a local repository; `patch/test/release_tags.js`).
- Versions continue from the forked ones; BCS's own releases from here on.

## The cluster map's colours (0.21.21)

Taken over from upstream after the fork: `waze-on-cluster` 0.17.0's "Cluster map colours" (pull request 404, without the keyframe
request; with commit cad940a's fix of the state file): `patch/cinemo_view_locate.js`, the cluster view part of `preload/wocpatch.c`,
record v 4 in `patch/inmem.js` and `daemon/src/files.rs`, `carplay-view` in `patch/patchd.js`, and their tests.

## Waze turns (0.19.0)

The Waze card reader and the guidance service come from JustAnotherPU's waze-hud
(https://github.com/JustAnotherPU/waze-hud, GPL-3.0-or-later): `src/screen_grab.*`, `src/hud_arrows.*`,
`src/hud_banner.*`, `src/hud_maparrow.*`, `src/hud_route.*`, `src/hud_draw.*`, `patch/hudguide.js`,
`patch/pmg_schema.js`, `patch/speedd.js`, their tests and `tools/hud_*.py`, `tools/route_calibrate.py`, with
their paths renamed to bcs-nav-map's. Their files keep their copyright and licence headers. Changed by BCS:
`hud_arrows.cpp` reads the card without a frame; `main.cpp` drives it (native backend only, `hud_mode` arrows
or off); `patchd.js` takes over the Waze HUD tool as it does Maps on cluster.
