# BCS Apps

Apps by BCS Automotive Solutions for BMW MGU head units (iDrive 7 / iDrive 8).

| Folder | What | Car |
|---|---|---|
| `id7/` | BCS YouTube 1.0.2 for iDrive 7: app `bcs_youtube`, service `bcs-youtube-d` 0.5.12 | ID7 |
| `id8/` | BCS YouTube 1.0.2 for iDrive 8: app `bcs_youtube8`, service `bcs-youtube-d` 0.5.3 | ID8 |
| `worker/bcs-logs/` | Cloudflare Worker that receives "Send logs" reports from cars and files them in the private repo `bcs-asia/bcs-logs` | server |

BCS YouTube is a GPL-3.0-or-later reskin of [RideTube by JustAnotherPU](https://github.com/JustAnotherPU/ridetube)
(iDrive 7) and BeeMTube2 by Waliworld (iDrive 8). Unofficial: not affiliated with YouTube, Google or BMW.
The original licences and credits are kept in each folder. What BCS changed: `BCS-RESKIN.md` and
`BCS-CHANGELOG-1.0.2.md` in each folder.

## Releases

ID7 and ID8 share this repository, so each has its own GitHub release tag. The Store reads the catalog of one tag:

- iDrive 7: `https://github.com/bcs-asia/bcs-apps/releases/download/id7/catalog.json`
- iDrive 8: `https://github.com/bcs-asia/bcs-apps/releases/download/id8/catalog.json`

Building an installable package needs the OAP SDK and the `ytdec` cross build (Docker). This was not done in the cloud
session that prepared this branch; nothing here has been run on a car yet.

iDrive 7:

```
cd id7
python3 kit/tools/build.py bcs_youtube
(cd native/ytdec && make target)
(cd native/bcs-youtube-d && MGU_STORE=/path/to/mgu-store ./build.sh)
python3 tools/release.py
```

iDrive 8 (builds and checks everything, then lays out `dist/release/`):

```
cd id8
(cd native/ytdec && make target)
MGU_STORE=/path/to/mgu-store tools/release_id8.sh
```

Upload every file of `dist/release/` to the release tagged `id7` or `id8`.

## Before shipping

- Test while parked: video and audio, the speed lock, the 12 V battery pause, uninstall/rollback.
- ID8 audio: the app now registers with BMW's player as `bcs_youtube8` / "BCS YouTube" (upstream was proven on a car
  as `jap_ridetube8` / "RideTube"). Check sound on an ID8 car before releasing.
- The upstream authors ask that RideTube is not sold, charged for, or bundled into a paid product.
