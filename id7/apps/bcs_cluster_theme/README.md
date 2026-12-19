# BCS CLUSTER (iDrive 7)

BCS's own performance themes on the instrument cluster. By BCS Automotive Solutions, GPL-3.0-or-later. Unofficial: not
a BMW product; no BMW artwork, logo or font in it.

| Theme | Rev counter |
|---|---|
| SPORT | twin wings that close in on the middle |
| APEX | a ring around the gear and the speed |
| LINEAR | a full-width bar |
| TRACK | a rising ramp; the gear plate goes red at the shift point |

- **Middle:** gear and speed. **Right:** oil, coolant, gearbox temperature, power, the driving mode.
- **Left:** the BC button steps through BCS NAV's phone map (with its turn card), the music (album, title, time) and the
  G-force. The app only listens to the button; BMW's own function stays.
- **Start animation:** `scene.js`. Everything is made and loaded hidden; it plays, inside the cluster's own renderer,
  only once every layer is ready. Nothing is sent while it runs.
- **Pages on the centre screen:** Themes, Use (parked only or while driving, driving modes, left pages), Settings (units, redline).
- **BCS Store lock:** as BCS NAV (`store_lock.js`): locked there, nothing is drawn here.

## What stays BMW's

The bottom bar (nothing is drawn under y 634), the warning lamps and the warnings: the cluster draws lamps over this
panel, and takes the panel off during a warning (bcs-nav-render README, "Arbitration"). BMW's own cluster comes back by
itself when the car's speed is not read any more, when the app ends, and when it hangs (the cluster fades ours out
after 4.5 s without a sign of life).

Covered while it is on: BMW's dials, the speed limit and the driver-assistance displays between them.

## Test

```sh
python3 kit/tools/build.py bcs_cluster_theme
make -C native/bcs-nav-render build/host/host_service      # the real renderer, for the test below
SHOTS=/tmp node kit/tools/test_cluster.js
node tools/cluster_preview/record.js /tmp/pv && python3 tools/cluster_preview/shoot.py /tmp/pv   # pictures of every theme
```
