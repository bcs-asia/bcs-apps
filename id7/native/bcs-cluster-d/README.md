# bcs-cluster-d

The car side of BCS CLUSTER. Two services:

| Service | Runs as | Does |
|---|---|---|
| `bcs-cluster-d` (clusterd.js, Node 8) | nobody, group tm_oap_app | the app's socket `/run/bcs-cluster-d/ctl.sock`; full size (a backdrop on the cluster panel and the map hosted there, bcs-cluster-render PROTOCOL.md "Hosting from layers"); the turn card on the HUD and on the full-size map; BCS TUBE's picture (`/dev/shm/mgu-video-ridetube`) as a video layer on the map slot / panel / HUD while the app says parked; `/run/bcs-cluster-d/video-wanted` for bcs-youtube-d |
| `bcs-cluster-guide` (guide/main.cpp) | hmi_5000 | reads the navigation's next manoeuvre and arrival time over SOME/IP (only reads) and draws the card; `/run/bcs-cluster-guide/card.json` |

`layout.js` is where things go (pure, tested), `mgvf.js` reads the decoder's frame file into cluster-render's atlas.
`vendor/cluster_render_client.js` is bcs-cluster-render's Node client (MPL-2.0, Robert Nisipeanu).

The guide compiles bcs-cluster-map's guidance reader and turn card (our fork of Robert Nisipeanu's waze-on-cluster,
GPL-3.0-or-later), with its own vsomeip name. `bcs-cluster-guide --example <dir> [kind distance road arrival remaining]` draws one card without SOME/IP.

```sh
node test/test_clusterd.js
make -C guide host && guide/build/host/bcs-cluster-guide --example /tmp/card
MGU_STORE=<mgu-store clone> ./build.sh      # the package: tests, the guide in Docker, the Store's packer
```
