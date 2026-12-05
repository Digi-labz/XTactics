# XTactics

Tactical map app for Android with shareable pins, drawn routes/areas, accurate movement tracking, real-time elevation, native hardware compass navigation, and optional Google Drive group sync.

## Download
- **Latest APK (v1.2.2):** [`xtactics.apk`](https://github.com/Digi-labz/XTactics/releases/latest/download/xtactics.apk) (also available directly in this repo root)

## Features
- **GPS Tracking over Satellite, Wi-Fi & Mobile Data:** Works outdoors and indoors with automatic network fallback and background recording.
- **Last GPS Connection Marker:** Automatically marks on the map where you last had a GPS connection if signal drops or tracking is off.
- **Dark, Accurate Movement Lines:** High-contrast solid tracks with accuracy-weighted Kalman smoothing and spike rejection.
- **Real-Time Elevation:** Live elevation HUD on the map and inside the Compass (GPS altitude with automatic terrain DEM fallback).
- **Native Hardware Compass:** Tilt-compensated True North compass with NATO mils, live MGRS grid, and **Find friend / Find pin / Tap map / Coords** navigation.
- **Google Drive Sync & Passcode-Protected Groups:** Store map data on your own free Google Drive via `google-sync/Code.gs`, with separate passcode-protected groups, manual **Upload / Download map data** buttons (manual by default), optional **Auto-sync** toggle, and optional **~10 min GPS location sharing**.

## Optional Google Drive Sync Setup (2 minutes)
1. Go to [script.google.com](https://script.google.com) → **New project** → paste `google-sync/Code.gs` → Save.
2. Click **Deploy → New deployment → Web app** (**Execute as: Me**, **Who has access: Anyone**) and authorize Google Drive access.
3. Paste the `/exec` Web App URL into **XTactics → ☰ Menu → Settings & sync → Google Drive sync**.
4. Open **☰ Menu → Group & Google sync** to create/join passcode-protected groups and tap **Copy invite** to share with friends.
