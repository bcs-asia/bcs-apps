# bcs-cluster-render: BCS's own copy of cluster-render

BCS Automotive Solutions' fork of Robert Nisipeanu's `cluster-render` (github.com/robertnisipeanu/idrive-apps, `native/cluster-render`,
commit 2cafdd61153b2b285aa34c2ba6c79347f2b53926, 2026-12-13), kept and built in this repository so BCS can debug,
change and release it on its own. GPL-3.0-or-later (cluster-render's `include/`, `client/`, `kit/`, `js/` and
PROTOCOL.md: MPL-2.0); every original licence, copyright line and third-party notice is kept.

What BCS changed:
- Names: `cluster-render` → `bcs-cluster-render`, `waze-on-cluster` → `bcs-cluster-map` everywhere (ids, systemd
  units, sockets in /dev/shm and /run, /var/opt folders, logs), by `tools/fork_rename.py`.
- Never beside Robert's own tools: every unit has `ConditionPathExists=!` on the original's /var/opt folder, and
  bcs-cluster-map's install refuses while Maps on cluster is installed (both would patch CarPlay / Android Auto and
  take the same cluster slots). Remove Maps on cluster and Cluster renderer in the Store first.
- Tests: the earlier releases the patcher's tests upgrade from are Robert's releases renamed
  (`tools/fork_history.py`, a local repository; `patch/test/release_tags.js`).
- Versions continue from the forked ones; BCS's own releases from here on.
