# BCS NAV (iDrive 7)

Your phone's navigation map on the instrument cluster and the head-up display, or BCS TUBE's picture there while
parked. By BCS Automotive Solutions, GPL-3.0-or-later. Unofficial: not affiliated with BMW, Apple, Google or Waze.

## What it does

| Setting | Choices | Who draws it |
|---|---|---|
| Show | Phone map · BCS TUBE · Off | |
| On | Cluster · HUD · Both | bcs-nav-map puts the map there |
| Map size on the cluster | Normal (the cluster's map slot) · Full (the middle of the cluster between the dials) | Normal: bcs-nav-map; Full: bcs-nav-d hosts the map on the panel |
| Turn card & arrival time on the cluster | Top · Below · Off | Normal: bcs-nav-map's card; Full: bcs-nav-d's |
| Turn card & arrival time on the HUD | on / off | bcs-nav-d |
| BCS TUBE | its picture on the cluster / HUD, **parked only** | bcs-nav-d (from BCS TUBE's decoder; bcs-youtube-d 0.5.18+ keeps decoding for it) |

- **Disclaimer** on the first start (I agree / Exit); nothing of BCS NAV's own is drawn before I agree.
- **BCS remote lock**: the app reads the BCS Store's lock from the updater's state (the same `bcs-remote-lock` marker
  in the BCS feed) and locks with the Store: everything off (the map too) and the lock page. The Store's
  one-time backdoor works here too: tap the BCS logo 10 times in a row.
- The app runs in the background (`startType: autostart`): it sends the car's speed to bcs-nav-d every second;
  without a fresh "parked" BCS TUBE's picture never shows on the cluster or the HUD.

## Needs

All from this repository: `bcs-nav-d`, `bcs-nav-map` and `bcs-nav-render` (BCS's own forks of Robert
Nisipeanu's waze-on-cluster and cluster-render: BCS-FORK.md in each). Only the Store's base tools (`mgu-deploy`,
`mgu-render`, `mgu-inputgate`) come from mgu-store, as for BCS TUBE. Installing BCS NAV from the BCS Store removes every other map-on-cluster app and its tools first (Maps on cluster, CarPlay map on cluster, CarPlay Map Mirror), automatically; what the Store can't remove yet is turned off by bcs-nav-map's install step.

## Known limits

- **Full size:** the cluster itself takes its media widget (the right-hand list) off screen whenever an app draws on
  the panel. The speed dial stays. The map stream is 1088x480, so full size shows its middle, scaled up 1.33x.
  The rect can be changed on the car in `/var/opt/bcs-nav-d/layout.json` (`{"full":{"x":416,"y":40,"w":1088,"h":640}}`).
- **BCS TUBE on the cluster** is a parked feature, at 15 frames a second: the cluster's link is narrow.
- iDrive 7 only (the map tool is iDrive 7 only; the renderer also runs on iDrive 8).

## Test

```sh
python3 kit/tools/build.py bcs_nav && SHOTS=/tmp node kit/tools/test_nav.js
node native/bcs-nav-d/test/test_clusterd.js
make -C native/bcs-nav-render test
python3 tools/fork_history.py && make -C native/bcs-nav-map test
```
