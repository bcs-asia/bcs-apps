# BCS Cluster Theme – ID7 (working name: RevCore)

Full-screen performance cluster app for BMW iDrive 7 (MGU) head units, shown on the centre display.
It does not modify the digital instrument cluster (separate control unit).

## Themes
- **APEX** – round tach, redline arc, shift lights, centre gear (`design/Main.dc.html`)
- **LINEAR** – full-width bar tach (`design/Linear.dc.html`)
- **TRACK** – rising tach band, gear block turns red at shift point (`design/Track.dc.html`)

## App screens
- Theme picker (`design/App.dc.html`)
- Settings: speed, boost and temperature units, shift lights on/off, shift-light start, redline (`design/Settings.dc.html`)

## Data shown
Speed, RPM, gear, boost, oil / coolant / intake temp, G-force, lap timer, 0–100.

## Status
- [x] Design mockups (Claude Design canvas source in `design/`)
- [ ] MGU app build
- [ ] Live vehicle data source
- [ ] BCS Store package and release
