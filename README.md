# BCS Apps

Apps by BCS Automotive Solutions for BMW MGU head units (iDrive 7 / iDrive 8).

| Folder | What | Car |
|---|---|---|
| `id7/` | BCS YouTube 1.0.2 for iDrive 7: app `bcs_youtube`, service `bcs-youtube-d` 0.5.12 | ID7 |
| `id8/` | BCS TUBE 1.2.1 for iDrive 8: app `bcs_youtube8`, service `bcs-youtube-d8` 0.5.7 | ID8 |
| `id7/apps/bcs_nav`, `id7/native/bcs-nav-d`, `id7/native/bcs-nav-map`, `id7/native/bcs-nav-render` | BCS NAV 1.0.0 for iDrive 7: the phone's map (CarPlay / Android Auto) on the cluster and HUD, full size, turn card and arrival time, BCS TUBE's picture while parked; app `bcs_nav`, services `bcs-nav-d` 0.1.0, `bcs-nav-map` 0.16.6 and `bcs-nav-render` 0.9.7 (BCS's own forks of Robert Nisipeanu's waze-on-cluster / cluster-render, BCS-FORK.md). Release tag `nav`: Actions → "Build and release BCS NAV" | ID7 |
| `id7/apps/bcs_cluster_theme` | BCS CLUSTER 1.0.0 for iDrive 7: BCS's own themes on the instrument cluster (SPORT, APEX, LINEAR, TRACK), the left side stepped by the BC button (BCS NAV's phone map, music, G-force). Draws through `bcs-nav-render`, no service of its own. Released with BCS NAV (`nav-dev`, then `nav`) | ID7 |
| `worker/bcs-logs/` | Cloudflare Worker that receives "Send logs" reports from cars and files them in the private repo `bcs-asia/bcs-logs` | server |

BCS YouTube is a GPL-3.0-or-later reskin of [RideTube by JustAnotherPU](https://github.com/JustAnotherPU/ridetube)
(iDrive 7) and BeeMTube2 by Waliworld (iDrive 8). Unofficial: not affiliated with YouTube, Google or BMW.
The original licences and credits are kept in each folder. What BCS changed: `BCS-RESKIN.md` and
`BCS-CHANGELOG-1.0.2.md` in each folder.

## Releases

ID7 and ID8 share this repository, so each has its own GitHub release tag. The Store reads the catalog of one tag:

- iDrive 7: `https://github.com/bcs-asia/bcs-apps/releases/download/id7/catalog.json`
- iDrive 8: `https://github.com/bcs-asia/bcs-apps/releases/download/id8/catalog.json`

GitHub builds and publishes them: **Actions → "Build and release BCS YouTube" → Run workflow**
(`.github/workflows/release.yml`). Choose `both`, `id7` or `id8`; tick **publish** to put the files on the
release cars install from. Without publish it only builds, and the files can be downloaded from the run's
Artifacts to check first. The workflow builds the `ytdec` video decoder in Docker, packs the app and the service,
runs the tests and writes `catalog.json`.

To build on your own Linux machine instead (Docker, Node 22, Python 3.12, ffmpeg, a clone of
`robertnisipeanu/mgu-store` as `MGU_STORE`), follow the steps in the workflow file.

## Developer source (BCS NAV)

New BCS NAV builds go to BCS's own test car first, through a release of their own:

- `https://github.com/bcs-asia/bcs-apps/releases/download/nav-dev/catalog.json`

The Store updates a component only from the source that installed it, so the test car takes BCS NAV from this source
(once: remove BCS NAV and its tools, add the source, install). Customers' cars read the public source and see nothing of
it. This repository is public, so the address is unlisted, not secret.

**Actions → "Build and release BCS NAV" → Run workflow**, publish ticked: channel `dev` from the branch being tested;
once it is stable, merge it and run channel `public` from `main` (the test car gets that build too).

## Before shipping

- Test while parked: video and audio, the speed lock, the 12 V battery pause, uninstall/rollback.
- ID8 audio: the app now registers with BMW's player as `bcs_youtube8` / "BCS YouTube" (upstream was proven on a car
  as `jap_ridetube8` / "RideTube"). Check sound on an ID8 car before releasing.
- The upstream authors ask that RideTube is not sold, charged for, or bundled into a paid product.
