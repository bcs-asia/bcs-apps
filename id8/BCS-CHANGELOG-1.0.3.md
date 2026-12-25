Activation 2026-12-11:
- Checks the same signed activation token as BCS Store (one token per car, written by the BCS Installer to /var/opt/bcs-activation/token.json): a copy installed outside the BCS Installer's activation step shows a lock screen instead of the normal app. A car already running this app keeps working (it is grandfathered from its own settings file the first time this version runs), so no action is needed on any car activated before this shipped. See apps/bcs_youtube/bcs_activation_check.js.

BCS modifications 2026-12-11. GPL notices retained.
- Explicit previous/next player controls; Fit/Fill labels.
- Strict no-crop Fit decoder source changes (requires rebuilding native decoder, do not reuse upstream binary).
- ID7 library navigation grouped; settings opens native menu. ID8 Beta 5 Library currently opens Watch later only; other library features require newer compatible service.
- Separate platform source trees; no universal catalog or vehicle validation yet.

BCS rebrand to own IDs 2026-12-11:
- Own package IDs: app `bcs_youtube` (ID7) / `bcs_youtube8` (ID8), service `bcs-youtube-d` (unit, socket /run/bcs-youtube-d, state /var/opt/bcs-youtube-d). Installs beside RideTube/BeeMTube instead of replacing them; no upgrade path from a car that has the upstream IDs (remove those first if you want only BCS).
- On-screen "RideTube" text is now "BCS YouTube" (app, menus, errors, phone remote, all translations); "from the MGU Store" is now "from the BCS Store". Original authors still credited (GPL).
- Logging IDs (OAA6 / RTB8) kept: ID8 audio was confirmed on a car with RTB8 and the service reads it to start BMW's player.
- Release scripts publish to bcs-asia/bcs-apps (tag id7 / id8), not upstream. ID8: ytdec is built from native/ytdec (BCS Fit change), never taken from the upstream release.
- ID7 "Send logs to the developer" goes to BCS's relay (bcs-logs.bcs-asia.workers.dev, worker/bcs-logs), which files the report in the private repo bcs-asia/bcs-logs. ID8 (service 0.5.3) has no log sending.

Activation removed 2026-12-11: BCS no longer uses the activation token; the token check (bcs_activation_check.js) and
its lock screen are gone from BCS YouTube / BCS TUBE. Nothing reads /var/opt/bcs-activation/token.json any more.

BCS YouTube 1.0.4 (iDrive 8), 2026-12-12:
- Own service id: bcs-youtube-d8 (unit bcs-youtube-d8.service, socket /run/bcs-youtube-d8, state
  /var/opt/bcs-youtube-d8), so it never clashes with the iDrive 7 service bcs-youtube-d in one source.
- Own Node.js: bcs-node22 (tools/bcs-node22, the same Node.js 22.23.4 binary), not RideTube's / BeeMTube's jap-node22.

BCS TUBE 1.3.0 (iDrive 8), service bcs-youtube-d8 0.6.0, 2026-12-24:
- Send logs (Settings, and Diagnostics): asks first, sends one report to BCS's relay (bcs-logs.bcs-asia.workers.dev), shows its
  code. Account, titles, ids, links, chassis number, e-mail and IP addresses are taken out on the car (logs.js, the iDrive 7
  service's redaction). In it: the service's log, ytdec's, the Diagnostics page.
- The report lists the skip button signals the car's interface catalog names (read from the file when a report is sent; nothing is asked of the
  car), for the previous / next buttons in a later version. The buttons do not work yet.
- Resume is faster: the first sound fetched holds the resume point (ytfetch --start-ms; before, the player waited for the whole sound).
- Not tested on a car. Released to customers on the owner's decision, to collect logs.

BCS TUBE 1.3.2 (iDrive 8), service bcs-youtube-d8 0.6.1, 2026-12-25:
- Works with BCS Updater, which BCS Store has of its own on a car where another Store stays: the lock and the free user ids are read
  from it when it is there, else from the car's updater as before.
- Not tested on a car.
