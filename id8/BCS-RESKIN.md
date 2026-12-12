# BCS YouTube visual prototype — ID8

Modified 2026-12-11. Unofficial, not affiliated with YouTube, Google or BMW. Internal branding prototype; obtain branding clearance before distribution.

Based on BeeMTube2 Beta 5 by Waliworld, based on RideTube by JustAnotherPU. Original LICENSE, THIRD_PARTY_LICENSES, README and copyright notices retained. GPL-3.0-or-later. Upstream author requests no commercial use; respect that request.

Changes: launcher name, play icon, palette, visible header, ID8 splash, app manifest version; own package IDs (bcs_youtube, bcs_youtube8, bcs-youtube-d8), so it installs side by side with RideTube / BeeMTube. Dependencies (bcs-node22, mgu-render, mgu-python, mgu-deploy) unchanged. Service and playback logic unchanged. Existing upstream diagnostic and translation strings may still contain original names.

Source only; not an installable package. Follow upstream build documentation with an authorized local OAP SDK. Do not publish upstream release workflows unchanged; configure a separate BCS release destination and validate dependency resolution before distribution. Test video/audio, vehicle speed gating, battery protection, and rollback while parked.
