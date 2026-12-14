# BCS MGU Simulator

Test BMW MGU apps on a PC before they go in a car. The simulator shows the **iDrive 7** and **iDrive 8** head unit
display (CID), the **instrument cluster** (Kombi, 12.3" 1920×720) and the **HUD**, with the iDrive controller,
touch and vehicle signals.

Apps built on the MGU app kit (BCS TUBE, RideTube, JustAnotherPU's mgu-apps and any other kit app) **run for real**:
their own code, through this repository's head-unit stub (`id7|id8/kit/tools/hu-stub.js`), against a fake GPU
renderer (mgu-render/1). Each frame the app sends is drawn in software and shown in the browser.

| Car | CID | Kombi | HUD |
|---|---|---|---|
| iDrive 7 (MGU) | 10.25", 1920×720, app full screen | 12.3" Live Cockpit Professional look, 1920×720 | 1200×400 |
| iDrive 8 (MGU22, curved display) | 14.9", 2880×960, app area 2880×764 under the status strip, over the climate bar | 12.3" driver side of the curved display, 1920×720 | 1200×400 |

## Start it

You need Node.js 22 and Python 3 on Linux or macOS. On Windows, use WSL: the apps talk to the renderer over Unix
sockets.

From the repository's top folder:

```
node tools/mgu-sim/sim.js
```

Then open:

```
http://localhost:8790
```

To open it from a phone or tablet on the same network as well:

```
node tools/mgu-sim/sim.js --lan
```

Other options: `--port 9000` picks another port. `--no-mock` turns off the mock BCS TUBE service.

## Using it

- **Apps**: *Build & run* builds an app from this repository (`id7/apps/*`, `id8/apps/*`) with `kit/tools/build.py`
  and starts it. The simulator switches to the app's car.
  - You can also drop a **.tgz / .mgu** package, or open an **MGU Store catalog** and choose *Install & run*. The
    BCS Apps ID7/ID8 catalogs and JustAnotherPU's catalogs are listed by default. *Add* takes any `catalog.json` URL.
  - The catalog's sha256 is checked on every download.
- **CID**: tap and swipe with the mouse or a finger.
  - On iDrive 7, the HMI's back arrow and home sit in the left column.
  - On iDrive 8, the home button is in the climate bar.
  - With no app shown, the CID shows an app home screen.
- **Controller**: turn the dial with the mouse wheel or by dragging it. Click it to press. ▲▶▼◀ tilt the dial, and
  MENU, BACK and HOLD (long press) work as on the car.
  - Keyboard: `,` / `.` turn, `Enter` press, `↑ ↓` and `Shift+← →` tilt, `Backspace` BACK, `H` MENU.
- **Vehicle**: speed, revs, gear, drive mode (ECO PRO / COMFORT / SPORT / SPORT+), 12 V battery, temperatures,
  lateral g, fuel and day/night.
  - *Demo drive* runs a loop: pull away, cruise, a bend, a fast stretch, brake to a stop.
  - Navigation picks a route and its source: BMW Maps, Waze or Google Maps.
  - The app gets all of it as SOME/IP signals, 20 times a second, with the same raw scaling the car uses.
- **Displays**: choose what the Kombi centre shows: turn card, map, full-screen map (speed on the left and media on
  the right stay visible), media, the CID's picture (video on the cluster) or a web page.
  - HUD modes: standard, navigation, sport (rev bar and shift light) or a web page.
  - You can overlay the touch areas an app claims, and save a PNG of each display.
- **App**: the running app's settings (changed live), the HMI buttons of its screen, and the renderer's view of it:
  dialect, placement, scale, frames and controller grab.
- **Log**: the app's log, the build's output and the simulator's messages.

## Web prototypes (cluster / HUD designs)

Any web page can be loaded into the Kombi centre, the whole Kombi, the HUD or over the CID app area. Use this to try a
cluster or HUD design, such as the BCS CLUSTER layouts, with live car data before building it for the car. The page
gets the car 10 times a second:

```js
window.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'bcs-sim') return;
  const v = e.data.vehicle;   // { speed, rpm, gear, mode, battery, coolant, oil, outside, fuel, range, gLong, gLat,
                              //   torque, limit, day, odo, nav: { source, maneuver, exit, street, distance, remaining, eta, arrived } | null }
  // e.data.car: 'ID7' | 'ID8', e.data.kombi / e.data.hud: the modes chosen
});
```

The page is shown at the display's own aspect ratio: Kombi centre 640×470 (ID7) or 800×520 (ID8), full Kombi
1920×720, HUD 1200×400.

## The mock BCS TUBE service

BCS TUBE needs its service (bcs-youtube-d / bcs-youtube-d8) on the car. The simulator starts a stand-in for it
(`mock-tube.js`) that speaks the same control socket protocol. It gives the app a signed-in account, Home with shelves,
Subscriptions, Watch later, search, channels and playlists, generated thumbnails, and a player whose time runs.
**Nothing goes to YouTube.** There is no real picture or sound: the video's rectangle shows a moving stand-in.

## What is real and what is simulated

| Real (the app's own code) | Simulated |
|---|---|
| The app, its screens, layout, fonts, themes, settings and their storage | The GPU renderer (frames drawn in software, close to mgu-render) |
| How it places itself on each car's screen | The HMI around the app (status strip, climate bar, back column, home screen) |
| Touch routing and claims, controller handling, the controller grab | Vehicle signals, the Kombi and HUD graphics (stand-ins for layout checks, not BMW's own) |
| Its reaction to speed (parked/driving), battery, gear and other signals | BCS TUBE's service (mock) |

What the simulator **cannot** check, so test these on the car:

- Installing, the Store, OTA updates, SSH, systemd services and native tools (ytdec, mgu-render, node22, inputgate).
- Real video, sound and the media player.
- BMW's own SDK and RHMI on the car.
- Apps that are not built on the MGU app kit, such as the BCS Store itself or apps that call BMW's oap-sdk RHMI
  directly. These are refused with a message.
- Exact pixel details of the GPU renderer. Clips, for example, are not applied; the kit's own `surface.js` makes
  the same approximation.
- On iDrive 8, BCS TUBE uses IterioDev's renderer dialect, where the HMI keeps the controller. As on the car, the
  app is used by touch there.

## Files

| File | What |
|---|---|
| `sim.js` | Server: the browser's API and event stream, building and importing apps, catalogs, signals, input |
| `app-host.js` | One app's process: the fake mgu-render, the head-unit stub's `runLive`, frames drawn and sent |
| `surface.js` | A renderer frame drawn in software (adapted from `id8/kit/tools/surface.js`) |
| `package.js` | Unpacks .tgz / .mgu / iDrive 8 source packages into a runnable stage |
| `mock-tube.js` | Stand-in for the BCS TUBE service |
| `public/` | The browser side: `app.js` (CID, controller, panels), `kombi.js` (Kombi and HUD), `vehicle.js` (the car) |
| `test/test_sim.js` | End-to-end test without a browser |
| `.sim/` | Imported apps, app data and catalog list (not committed) |

Test:

```
node tools/mgu-sim/test/test_sim.js
```
