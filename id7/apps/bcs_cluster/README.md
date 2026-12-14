# BCS CLUSTER (iDrive 7)

Your phone's navigation map on the instrument cluster and the head-up display, or BCS TUBE's picture there while
parked. By BCS Automotive Solutions, GPL-3.0-or-later. Unofficial: not affiliated with BMW, Apple, Google or Waze.

## What it does

| Setting | Choices | Who draws it |
|---|---|---|
| Show | Phone map · BCS TUBE · Off | |
| On | Cluster · HUD · Both | bcs-cluster-map puts the map there |
| Map size on the cluster | Normal (the cluster's map slot) · Full (the middle of the cluster between the dials) | Normal: bcs-cluster-map; Full: bcs-cluster-d hosts the map on the panel |
| Turn card & arrival time on the cluster | Top · Below · Off | Normal: bcs-cluster-map's card; Full: bcs-cluster-d's |
| Turn card & arrival time on the HUD | on / off | bcs-cluster-d |
| BCS TUBE | its picture on the cluster / HUD, **parked only** | bcs-cluster-d (from BCS TUBE's decoder; bcs-youtube-d 0.5.18+ keeps decoding for it) |

- **Disclaimer** on the first start (I agree / Exit); nothing of BCS CLUSTER's own is drawn before I agree.
- **BCS remote lock**: the app reads the BCS Store's lock from the updater's state (the same `bcs-remote-lock` marker
  in the BCS feed) and locks with the Store: everything off (the map too) and the lock page. The Store's
  one-time backdoor works here too: tap the BCS logo 10 times in a row.
- The app runs in the background (`startType: autostart`): it sends the car's speed to bcs-cluster-d every second;
  without a fresh "parked" BCS TUBE's picture never shows on the cluster or the HUD.

## Needs

All from this repository: `bcs-cluster-d`, `bcs-cluster-map` and `bcs-cluster-render` (BCS's own forks of Robert
Nisipeanu's waze-on-cluster and cluster-render: BCS-FORK.md in each). Only the Store's base tools (`mgu-deploy`,
`mgu-render`, `mgu-inputgate`) come from mgu-store, as for BCS TUBE. **Remove Robert's "Maps on cluster" app, its tool
and "Cluster renderer" first**: BCS Cluster Map refuses to install beside them (same CarPlay patch, same slots).

## Known limits

- **Full size:** the cluster itself takes its media widget (the right-hand list) off screen whenever an app draws on
  the panel. The speed dial stays. The map stream is 1088x480, so full size shows its middle, scaled up 1.33x.
  The rect can be changed on the car in `/var/opt/bcs-cluster-d/layout.json` (`{"full":{"x":416,"y":40,"w":1088,"h":640}}`).
- **BCS TUBE on the cluster** is a parked feature, at 15 frames a second: the cluster's link is narrow.
- iDrive 7 only (the map tool is iDrive 7 only; the renderer also runs on iDrive 8).

## Test

```sh
python3 kit/tools/build.py bcs_cluster && SHOTS=/tmp node kit/tools/test_cluster.js
node native/bcs-cluster-d/test/test_clusterd.js
make -C native/bcs-cluster-render test
python3 tools/fork_history.py && make -C native/bcs-cluster-map test
```
