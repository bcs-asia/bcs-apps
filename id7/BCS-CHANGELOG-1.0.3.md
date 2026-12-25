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

BCS YouTube 1.0.3 (iDrive 7), service bcs-youtube-d 0.5.13, 2026-12-11:
- Search page: no Menu tile (the rail's Settings opens the menu); an X in the results heading clears the search.
- Picture size is a list: Fit (whole picture, black bars), Stretch (new: whole picture over the whole screen, nothing
  cut, the picture widened), Fill (top and bottom cut). Default Stretch. ytdec --stretch, rebuilt.
- Video quality is a list (opens upwards) with 1080p added (Auto, 1080p, 720p, 480p, 360p).
- Next (screen, steering wheel, end of a video) plays YouTube's up next for the video: the same channel first, then
  what matches the search it came from; the list it was picked from only when there is none.
- Pull a page down to refresh it; the rail's Home goes back to the top of Home and reloads it.
- What's new notes for 1.0; translations for every new line; 13 Chinese characters added to the Chinese menu font.
- (test_ridetube.js's full-screen part updated for the Library rail in 1.0.5.)

BCS YouTube 1.0.4 (iDrive 7), 2026-12-11:
- Picture size defaults to Fit; Stretch and Fill are options. Every choice is kept in the app's settings.json and used
  at the next start (picture "reset": 1 moves cars that had 1.0.3's Stretch default to Fit once).
- Settings: the rail's Settings opens a page of its own - Playback (Picture size, Video quality, When a video ends,
  Language), Driving (Skip ads, Video while driving, Show Shorts, 12 V battery protection), Account (Sign in / out,
  Phone remote, Health check, Send logs). The settings list is down to those 8; members-only videos, the six
  SponsorBlock choices, automatic downloads, yt-dlp updates and the Store proxy keep their defaults, unlisted.
- Skip ads: one switch, on by default: sponsors, self-promotion, reminders and intros skipped; end cards keep their
  Skip button.
- Video while driving: on by default ("reset": 1 for cars that saved it off), no question page.

BCS TUBE 1.0.5 (iDrive 7), service bcs-youtube-d 0.5.14, 2026-12-11:
- Renamed BCS TUBE (title, menus, every translation); BCS's own icon (red play on black glass).
- Player: bigger buttons for a moving car - Previous, Back 10 s, Play, Forward 10 s, Next on one bottom row; CC,
  Quality and one Zoom button (the expand icon: Fit -> Stretch -> Fill, no list) as pills above it; Close in the top bar.
  No Repeat button (When a video ends: Play next / Repeat stays in Settings).
- Closed captions (CC): YouTube's own track in the app's language (else the car's), else auto captions; on/off kept.
  Service: `captions` cmd (yt-dlp, run as the fetch user), cached per video.
- Loading a video shows its thumbnail, title, channel and length with a progress ring.
- Volume: a new pill at the right edge; shown only when the driver changes the volume (no longer on navigation prompts
  or chimes, which move the active volume only).
- Search page redesigned: a search bar, Recent chips with Clear all, results as a two-column list; X clears.
- Settings page: "Developed by BCS" with the version.
- No activation check (the PR #6 token gate was removed before release: BCS dropped the activation token).
- Tests: test_ridetube.js passes in full.
- Not tested on a car: captions download (no network here), the volume fix, pull-to-refresh.

Activation removed 2026-12-11: BCS no longer uses the activation token; the token check (bcs_activation_check.js) and
its lock screen are gone from BCS YouTube / BCS TUBE. Nothing reads /var/opt/bcs-activation/token.json any more.

BCS TUBE 1.0.6 (iDrive 7), 2026-12-11:
- Settings: the choice rows (Picture size, Video quality, When a video ends, 12 V battery) drew every pill at the row's
  end, one over another; each is drawn at its own place again (the taps were already right). A test now checks it.
- Stretch only where the service has it (bcs-youtube-d 0.5.14+, told by its captions cap): with an older service the
  Zoom button goes Fit -> Fill and Settings shows "Update the BCS TUBE service" next to Picture size. A Stretch chosen
  earlier plays as Fit until the service is updated.
- Tools removable after their source is gone: our tool packages (bcs-youtube-d, Full-width touch; ID8: bcs-youtube-d,
  jap-node22 kit from this repo) now carry "uninstallable": true in their own component.json too (release.py
  mark_uninstallable). mgu-store's packer leaves it to the catalog, and the updater reads the installed copy once no
  source lists the tool (a USB stick out, a source removed) - so BCS Store showed no Remove. Takes effect from the next
  install of each tool; a 0.5.12 already on a car shows Remove again once its source lists it (stick back in, or the
  id7 catalog.json source).

BCS TUBE 1.0.7 (iDrive 7), 2026-12-12:
- No "Resumed at" / "Start over" buttons: a video played before just carries on where it was left.
- The rail's Home from another page (Search, Subs, ...) brings Home back where it was (its scroll; shelves at their
  start); pressed again on Home it goes to the top and reloads, as YouTube.
- Zoom button: its line under the mode (Fit · Stretch · Fill, or Fit · Fill) drawn inside the button (it ran out).
- 1080p as Stretch: offered only with bcs-youtube-d 0.5.14+ (an older one plays 720p for it).
- Settings: the BCS Store's own BCS logo (bcs_logo.js, from app-store brand/bcs_logo_header.png); the version line
  shows the service too (v1.0.7 · bcs-youtube-d 0.5.14), a row higher when there is no room beside the buttons.
- Player: the drawn Home and Back in the left column work where Full-width touch gives the app that column (the HMI
  no longer sees taps there): Home leaves the app for the car's screen, Back goes back to the list.

BCS TUBE 1.0.8 (iDrive 7), service bcs-youtube-d 0.5.15, 2026-12-12:
- Own Node.js: the service now requires bcs-node22 (mgu-apps' jap-node22 22.23.4, sha256-checked, repacked by
  release.py under BCS's id - the same Node binary) and runs /var/opt/bcs-node22/current/bin/node. BCS TUBE no longer
  shares jap-node22 with RideTube / Moonride: both can be installed side by side, and removing one never takes the
  other's Node. Full-width touch (mgu-render-id7-touch) stays shared on purpose: it is one renderer setting.
- A video starts with the picture alone: no panel when it starts or resumes (a tap brings it).
- CC: its button opens a list - Off, English, Bahasa Melayu, 中文 (简体), 中文 (繁體), 한국어, 日本語 - kept; English by
  default. A track in another language is not shown ("No subtitles in this language").
- Up next (as YouTube): push the picture up (or scroll down on the touchpad) and the video's related list opens on the
  right - thumbnails, titles, channel, length; drag it, tap one to play; X closes it.
- Volume pill on the left.
- Next (screen and steering wheel): "Loading..." while YouTube's up next comes, 4 s at most, then the list the video
  came from; "No next video available" when there is nothing (it said nothing before, and waited up to 20 s).

BCS TUBE 1.0.9 (iDrive 7), service bcs-youtube-d 0.5.16, 2026-12-12:
- The left column's back arrow works: without Full-width touch it is the app's own button, just right of the HMI's
  column (the HMI's back does nothing there in a full-screen app).
- The picture pulled down: the Up next list closes; with no list, the next picture size (Fit -> Stretch -> Fill), said.
- Next is YouTube's own pick, always the same for the same list (no chance): music (an MV, a song, a music channel) is
  followed by music; else what matches the search, then the same channel, else YouTube's first.
- Autoplay at a video's end plays one video (it started one each frame until the next began: several in a row, then a
  stop), and the 5 s preview shows each time.
- Up next: at its end, more of the same kind (the related list of its first videos), up to 6 rounds.
- Search: at its end, the next page of results (service cap searchmore).
- Home pulled to refresh: Home's next page - new videos (service cap feedmore), not YouTube's same first page.

BCS TUBE 1.0.10 (iDrive 7), 2026-12-13:
- The left back arrow really taps now: its button was placed in screen pixels where the page's units were wanted
  (1.2 x off: below and right of the arrow drawn). Mapped through the place; a test taps where it is drawn.
- Faster starts: the service looks up the stream ahead (prefetch) for the video Next / autoplay would pick (its up
  next list now asked 1.5 s into a video, was 4 s) and for a fresh search's first result - the controller's dwell
  prefetch never ran for a finger.
- The loading screen has Previous and Next, and pushing the picture up opens Up next there too.
- Next for music (next_pick.js, its own test): the most alike among YouTube's first 20 - a music video, the same scene
  (K-pop by Hangul or its labels: HYBE, SMTOWN, JYP, YG, 1theK, Stone Music, Mnet...), the same script, the same
  artist a little (others of the kind welcome). A K-pop MV is followed by K-pop, C-pop by C-pop.

BCS TUBE 1.0.16 (iDrive 7), service bcs-youtube-d 0.5.21, 2026-12-17:
- BCS NAV's media page on the instrument cluster: the service writes what plays (title, channel, place, length) and the
  thumbnail's middle square to /run/bcs-youtube-d (RAM), readable by BCS NAV's app uid alone; nothing without BCS NAV.
- Not tested on a car.

BCS TUBE 1.0.15 (iDrive 7), service bcs-youtube-d 0.5.20, 2026-12-15:
- Home pull to refresh shows new videos: the service reads up to 3 of YouTube's next Home pages in one refresh (until 24 videos not shown before; repeats left out), and the app keeps a list of what Home has shown (the last 600) - on a refresh new videos and shelves come first, shelves of only seen videos go. With nothing new left, Home loads from its start again.

BCS TUBE 1.0.14 (iDrive 7), service bcs-youtube-d 0.5.18, 2026-12-14:
- Resume much faster: the audio head of a resumed video now holds the resume point and a minute past it (ytfetch
  audio_ranged: need = start + max(HEAD_MIN_MS, 1.5x the rest), all connections from the start). Before, the head was
  the first minute only, and the player waited at the resume point for the whole audio.m4a.
- Loading screen: the background picture back (the video over the whole screen, dimmed); the card's picture sharp - a
  640x360 one (service cap bigthumb: thumb.js --big, hq720 / sddefault averaged down) drawn 1:1 at whole pixels; the
  text sharp - at the font atlases' own pixel sizes (44, 48 for Chinese / Korean, 32, 24), not resampled. The player's
  top bar title and channel too (32 / 24 px).
- The app reads lines up to 2 MB (the 640x360 picture is 1.23 MB of base64; 1 MB lines were dropped).
- test_ytd's "wrong clock" check no longer reads the fake job's file half-written (it failed now and then).

bcs-youtube-d 0.5.19 (iDrive 7), 2026-12-14:
- BCS NAV: while /run/bcs-nav-d/video-wanted is fresh (under 3 s; bcs-nav-d touches it every second only
  while its app says the car is parked), the picture is decoded with BCS TUBE's player off the centre screen too, so
  BCS NAV can show it on the instrument cluster / HUD. Stale or missing: as before (only the app's own ask).
- Not tested on a car.

BCS TUBE 1.0.17 (iDrive 7), service bcs-youtube-d 0.5.22, 2026-12-22:
- Videos start much sooner, long and resumed ones most: the sound starts from its first 20 s whatever the video's length
  (an hour's video waited for ~12 min of sound), a resume fetches from its own point on (not everything before it), the
  sound's download starts beside the video's index, the stream lookup with the tap (it waited for the History, up to
  2.5 s), and 2.5 s of picture is enough to start (was 6 s). Longer sound heads follow while the rest downloads.
- Pictures: one helper with kept connections makes them all, 6 at a time (was a new process and connection for each).
- Home shows at once after a start, as it was last; the new one replaces it when it comes.
- Previous / next buttons: the service also finds the car's skip buttons (steering wheel, centre panel) in the car's own
  catalog and listens to them; one press said by two signals is one skip. The log says which were found (`keys: ...`).
- Not tested on a car: all of it. The panel's button depends on this car's catalog naming it.

BCS TUBE 1.0.18 (iDrive 7), service bcs-youtube-d 0.5.22 (unchanged), 2026-12-22:
- The rail's Search goes to the top: pressed far down the results, the search bar shows again at once, the results kept
  and nothing searched again; from another page the Search page opens at its top too. Back from a video still lands
  where the list was left.
- Not tested on a car.

BCS TUBE 1.0.20 (iDrive 7), service bcs-youtube-d 0.5.24, 2026-12-23:
- The car's next / previous buttons work without any setting. 1.0.19 (test only, never public) had a page to find the signal;
  the owner's car showed CenterStack.statusPushButtonSkip = TASTE_SKIP_MINUS_RECHTS_BETAETIGT for next. The search did not
  know the "MINUS" in that name. It is built in now, with LINKS as previous. Still only listened to, nothing is sent.
- A car that never says a button was let go: a press counts as a tap, not as a long hold.
- 1.0.19's page, its texts and its teaching code are not in this version.
- Names from the car's log report XJAU9C4Y: RECHTS next, LINKS previous, KEINE_AKTION let go; the same signal for all four
  buttons taught (steering wheel and centre panel). This build itself was not tested on a car.

BCS TUBE 1.0.21 (iDrive 7), service bcs-youtube-d 0.5.25, 2026-12-25:
- BCS Cluster (1.12.2 and later) gets what plays too: title, channel, time and the video's picture, as BCS NAV since 0.5.21, in files of its own.
- Not tested on a car.

BCS TUBE 1.0.23 (iDrive 7), service bcs-youtube-d 0.5.26, 2026-12-25:
- Works with BCS Updater, which BCS Store has of its own on a car where another Store stays: the lock, the proxy setting and the free
  user ids are read from it when it is there, else from the car's updater as before.
- Not tested on a car.
