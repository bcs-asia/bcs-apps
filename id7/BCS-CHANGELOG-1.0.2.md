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

BCS YouTube 1.0.3 (iDrive 7), service bcs-youtube-d 0.5.13, 2026-12-11:
- Search page: no Menu tile (the rail's Settings opens the menu); an X in the results heading clears the search.
- Picture size is a list: Fit (whole picture, black bars), Stretch (new: whole picture over the whole screen, nothing
  cut, the picture widened), Fill (top and bottom cut). Default Stretch. ytdec --stretch, rebuilt.
- Video quality is a list (opens upwards) with 1080p added (Auto, 1080p, 720p, 480p, 360p).
- Next (screen, steering wheel, end of a video) plays YouTube's up next for the video: the same channel first, then
  what matches the search it came from; the list it was picked from only when there is none.
- Pull a page down to refresh it; the rail's Home goes back to the top of Home and reloads it.
- What's new notes for 1.0; translations for every new line; 13 Chinese characters added to the Chinese menu font.
- Known: test_ridetube.js's full-screen part (it runs once the app is built) still expects RideTube's original rail
  (Watch later / Playlists / History on the rail), which the 1.0.2 reskin replaced with Library.
