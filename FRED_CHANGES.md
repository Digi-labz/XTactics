# XTactics – changes by Fred (2026-12-02)

XTactics is the successor of **TakNav**. Fred created it on 2026-12-02 from the TakNav project
(TakNav v015 web code) and reorganised it. **Read this before changing anything.**

- **Old app archived (copy, original left in place):** `C:\Users\JStee\AI\AppStudio\archive\Taknav-20261202`
  (the original `AppStudio\projects\Taknav` was NOT deleted – delete it yourself once XTactics is confirmed working).
- **This project:** `C:\Users\JStee\AI\AppStudio\projects\XTactics`
- **App id:** `com.jordan.xtactics` · **name:** XTactics · v1.0.0 · different app id than TakNav, so both can be installed side by side.
- **Signing:** same as TakNav – AppStudio debug build (`gradlew assembleDebug`, `%USERPROFILE%\.android\debug.keystore`,
  same certificate SHA-256 `ddaca486…5e87a` as Taknav-android.apk).
- **Build:** AppStudio → build XTactics (android), or manually: `npx cap sync android` then `android\gradlew.bat assembleDebug`.
  APK: `android\app\build\outputs\apk\debug\app-debug.apk` → `AppStudio\artifacts\XTactics-android.apk`.

## Rules to keep
1. **Plain JS, no bundler / no build step.** Files in `www/js` are classic `<script>` tags sharing globals;
   **load order in `index.html` matters** (core → map → ui → features → main.js). Add new files in the right spot.
2. **No user data in the app package.** Fresh install = empty map + "create profile" screen. Everything is in the
   phone's localStorage (`xt.*` keys). Never put pins/profile/test data in `www/`.
3. **Links-only is the default.** Supabase is optional (Settings) and the app must keep working fully without it.
4. **Never send SMS/messages silently.** ALERT opens the SMS app pre-filled; the user presses send.
5. Libraries are bundled locally (`www/vendor`, `www/leaflet`) – no CDN at runtime (offline use).
6. Keep the TakNav popup guards in `js/map/map.js` (`popupIsOpen`, `tapDismissesPopup`, `NO_PIN_TAP`, stopPropagation) –
   they fix the old "tapping a popup drops a pin" bug.

## Structure
```
www/index.html                 layout + all modals, script order
www/style.css                  TakNav dark tactical UI + XTactics additions (.xt-modal, menu, fields, QR, events)
www/js/core/util.js            helpers: esc, uid, $, el, fmt*, haversine, mapsLink, toast, sfx, copyText
www/js/core/storage.js         KEYS (xt.*), Store, View (filters/checkbox state), Settings (mode links|supabase)
www/js/core/profile.js         local-only profile (username, callsign, color, id) + first-run screen
www/js/map/icons.js            shapes + tactical icon catalog, iconFor() (event diamond, G = global, sender initial)
www/js/map/map.js              Leaflet map, base layers, labels, tap/popup guards, saved view
www/js/ui/widgets.js           icons, buttons, modal helpers, messages + photos sections
www/js/features/layers.js      per-sender layers, visibility (user checkboxes, Global pins), owner filter, Layers panel
www/js/features/pins.js        pin model, markers, popup (share, global, event, photos, messages)
www/js/features/route.js       route through my own pins
www/js/features/gps.js         GPS tracking/tracks (background geolocation)
www/js/features/lines.js       drawn lines/areas
www/js/features/events.js      events, countdown, reminders, RSVP, alert list, SMS alert
www/js/features/share.js       link/QR codec, pack/unpack, merge incoming, share + paste + import preview
www/js/features/filetransfer.js  export/import JSON file (also reads old TakNav exports)
www/js/features/sync-supabase.js optional Supabase live sync
www/js/features/settings.js    Settings panel (mode, Supabase keys, link page, SMS separator)
www/js/main.js                 menu + init() (APP_VERSION here)
www/vendor/                    supabase.js (UMD), qrcode.js – refresh with `npm run vendor` (tools/copy-vendor.js)
supabase/schema.sql            tables + Row Level Security + realtime (tested on Postgres 17 with RLS checks)
SETUP_SUPABASE.md              step-by-step setup for Jordan
web-link/index.html            optional https landing page (makes links tappable in SMS)
tools/make-icons.py            regenerates launcher icons + splash (Python + Pillow)
android/…/MainActivity.java    turns "Share → XTactics" text into an xtactics:// link
android/…/AndroidManifest.xml  xtactics:// deep link, SEND text/plain, READ_CONTACTS, <queries> sms/geo/https
```

## What changed vs TakNav
- Renamed to XTactics, new app id, new crosshair-X launcher icon + dark splash.
- Code split from one 2,546-line `app.js` into the modules above (same look and behaviour).
- **One local profile per phone** (TakNav's multiple-callsign switching dropped). Items carry `ownerId`/`owner`.
  On first run any old-format items are claimed as mine (`claimLegacyItems`).
- Storage keys moved from `taknav.*` to `xt.*` (no migration needed – new app id = fresh storage).
- Bugs fixed while porting: `renderLine` leaving stale layers, GPS `setInterval` stacking on every start,
  GPS on/off state saved but never resumed after restart.
- Menu (☰) holds Labels, Route, Filter, Paste link, Alert list, Export, Import, Profile, Settings, Clear.

## Features
**Sharing (links mode, default):** Share button (top bar, and in every pin/line/track popup) → pick pins, lines,
tracks, coordinates or *my current location* → Android share sheet / Copy / QR code.
- Token = `XT1z` + base64url(deflate-raw(JSON)) (`XT1j` = uncompressed fallback). Link = `xtactics://o?d=<token>`
  (or `<link page>#<token>` if a https link page is set in Settings).
- Receiving: tap the link, or in Messages use **Share → XTactics**, or ☰ → **Paste link**. An import preview shows
  what is new/updated; items go into a **layer named after the sender**.
- Layers panel: checkbox per sender (hide/show), zoom, **delete layer**; **Global pins** checkbox hides/shows all global pins.
- Re-sharing sends updates (newer `upd` wins) and deletions (tombstones, last 30). Re-importing is idempotent;
  your own items coming back are ignored. Photos are not in links (too big) – Export file still includes them.
- Live location share appears as a "name @ time" position marker in the sender's layer.

**Global pins:** "Global" checkbox in a pin popup. Badge **G**. Links mode: travels with shares;
Supabase: visible to everyone on the project.

**Events:** pin popup → Make event: title, details, date/time (quick buttons), countdown on the pin label + popup,
reminders (local notifications at chosen offsets, in-app fallback), ☰ → events list.
- **ALERT** button: opens the SMS app pre-filled with everyone on the **alert list** (☰ → Alert list: add from
  contacts or type numbers) and a message with title, time, details, a **Google Maps link** (works without the app)
  and the **XTactics link** that zooms to the event. Jordan presses send.
- **RSVP**: Going / Can't / On my way + note. Links mode → creates a reply link to send back; when the organiser
  opens it the answer appears on the event. Supabase → syncs automatically.

**Optional Supabase live sync:** Settings → Supabase (URL + anon/publishable key). Anonymous sign-in per phone,
RLS: own + global + followed items. Opening someone's link while sync is on follows them; their changes arrive via
Realtime + 60 s poll. Deleting a layer unfollows. See `SETUP_SUPABASE.md`.

**Permissions** are asked only when a feature needs them: location (GPS/locate), background location (tracking),
notifications + exact alarms (reminders), contacts (Add from contacts). Each has a fallback if denied.

## Tests done by Fred
- Headless two-phone browser test (37 checks, all pass): first run/no data, pins/popup guards, share link + QR,
  decode round trip, import into sender layer, idempotent re-import, user + Global checkboxes, persistence,
  event link zoom, RSVP reply link, update/delete propagation, live location, own-link ignore, TakNav file import,
  export only mine, Supabase lib failing gracefully offline.
- `schema.sql` run on Postgres 17 with a Supabase-like auth stub: RLS checks pass (no forged owners, follow gating,
  global visibility, response gating, kick, anon denied).
- Debug APK built and inspected (package, permissions, intent filters, signing).

## 2026-12-03 late - v1.1.0 + v1.1.1: compass, grid nav, track toggle, swipe draw, groups, pin lock

New files: `www/js/core/grid.js` (DMS/UTM/MGRS/bearing/mils, round-trip tested), `www/js/features/compass.js`
(heading dial + device sensor, target by map tap, distance/bearing/ETA, lock heading; exports `window.Compass`),
`www/js/features/gotagrid.js` (coordinate entry -> GO / NAVIGATE), `www/js/features/group.js` (Supabase group panel),
`www/vendor/mgrs.js` (vendored npm `mgrs`, note it takes [lng, lat]).

- **GPS tracking vs track lines are separate now**: `View.showTracks` (menu "Track lines") hides the recorded
  lines while GPS keeps recording. `toggleTrackLines()` in gps.js.
- **Swipe line drawing** (lines.js `initSwipeDraw`): touch-drag while DRAW is on records vertices every ~10 px,
  Douglas-Peucker simplified on release; quick taps still add single vertices; mouse keeps the old behaviour.
  `suppressClick` in map.js stops the release tap from adding a duplicate vertex.
- **Pins are locked when placed** (`pin.lock`, default true). `pinMovable()` = mine or a global pin, never a
  live-position pin; `pinUnlocked()` = movable AND unlocked -> that is what sets Leaflet `draggable`.
  The popup has a "Lock position" checkbox (yours and global only) and an unlocked pin shows an amber
  arrow badge. Leaflet only builds the drag handler at creation time, so `refreshPinLock()` recreates the marker.
  Lock state travels in shared links/codes (`packPin.k`).
- **Supabase groups** (`xt_groups` + `xt_group_members` + `xt_create_group/xt_join_group/xt_leave_group`,
  all SECURITY DEFINER; `xt_items.group_code`): one 6-character code and everything you make syncs to the
  group automatically - no links. One group per phone. `Settings.sbGroup/sbGroupName`.
  `Sync.pushed` is now `{t, g}` per uid (old number format still read) so changing group re-pushes everything.
  Members are also written into `xt_follows` so the item read policy applies to older rows too.
  Panel: ☰ Menu -> Group (auto-sync). RLS: members read their own + global + followed + their group's items.
- **Setup**: everyone enters the same project URL + anon key, then one person creates the group and reads the
  code out to the rest. Re-run `supabase/schema.sql` (idempotent, upgrades the old schema in place) and turn on
  anonymous sign-ins. SETUP_SUPABASE.md step 6 documents it.
- Version 1.1.1 (`versionCode` 4).

### v1.1.1 layout pass (3B vision + layout checker)
- Phone top bar: buttons were 30x34 -> now **36x44** (min 44px tap target), gap 1px, title 11px nowrap,
  `#count` shrinks with an ellipsis instead of pushing buttons off. Zoom control offset 64 -> 76px.
- `button.xt-x` (modal close) 32x28 -> **40x40**; `.xt-mini` 30 -> **34px**; `.xt-coord-txt` 30 -> **36px** + min-width 0.
- Pin popup: `.leaflet-popup-content` gets `padding-right: 26px` so the name field never sits under the X;
  name input right padding 34 -> 44px. Lock row is two lines (bold title + muted hint, top-aligned to the box).
- `.icon-grid button` sets `color: var(--tk-text)` (monochrome emoji fallback was black-on-dark, contrast 1.1:1).
- `#lightbox img` had no src -> "image did not load" warning; now a 1x1 transparent data URI.
- Remaining layout-checker "overlaps" are the popup floating over map controls (SAT/TOPO + the marker) - expected.
- 7B vision could not be loaded: LM Studio holds 15.8/16.3 GB on the 5070 Ti (~0.3 GB free) and the loader wants
  ~7 GB on one GPU; the B65 (32 GB, ~24 free) is not the GPU it probes. Used Qwen2.5-VL **3B** on zoomed crops instead.

### v1.1.2 pin popup smaller + lock button + pins shrink on zoom-out
- **Lock moved into the popup's bottom action row**: it is now the first button (padlock icon, LOCKED /
  UNLOCKED) instead of a checkbox floating above the coordinate field, which is where it used to collide.
  Amber button + amber ↔ badge on the marker = unlocked and draggable (same rule as before).
- **Pin popup ~15% smaller** (`.leaflet-popup.tk-popup .pin-pop` overrides only, so line/route popups keep
  their size): text 14→12px, rows/swatches/icon buttons/messages/photos/emoji grid all scaled ~0.85,
  max-width 330→288px, max-height 70→64vh, close button 26px. Tap targets held at 32-34px (the layout
  checker flagged 30px) - the popup got smaller without becoming finger-hostile.
- **Pins shrink when you zoom out** (`updatePinScale()` in map.js writes `--pin-scale` on the map container):
  100% at zoom >= 14 down to 45% at zoom 3, in 5% steps per zoom level. `.tk-pin` scales with
  `transform-origin: 50% 100%` so the pin tip stays exactly on its coordinate; the Leaflet hit-box keeps its
  full 32x44 size so a shrunken pin is still easy to tap. Labels shrink through `--pin-lbl`/`--pin-max`
  font-size/max-width (never transform - Leaflet positions tooltips with its own inline transform).
- versionCode 5 / versionName 1.1.2.

### v1.1.3 popup 30% smaller again + pins tiny by default
- **Pin popup ~30% smaller on top of the last pass** (so ~0.6x the original window): base text 12→11px,
  max-width 288→244px, max-height 64→55vh, gaps 8→5px, section-card padding 7/8→5/6px, swatches 32→26px,
  style buttons 33→27px, emoji grid 29→24px cells (max-height 122→96px), photos 55→46px, action buttons
  40→36px tall, close button 24→22px. Paddings were cut harder than the text so it stays readable; the
  layout checker's "small to tap" notes are the expected cost of a compact popup (26-30px targets).
- **Pins are now tiny unless you zoom in**: `updatePinScale()` re-anchored - 100% only at zoom >= 17,
  -8% per zoom level, floor 35%. At county/state view a pin is a small dot; it grows as you zoom in on it.
  Tip still lands exactly on the coordinate (bottom-centre origin) and the tap target never shrinks.
- **Pin name labels hide below 0.62 scale** (container gets `.pin-tiny`), so a crowded area is just dots
  until you zoom in - line + route distance labels are unaffected.
- versionCode 6 / versionName 1.1.3.

### v1.1.4 left tool rail (no header bar) + separate PEN tool
- **The header bar is gone.** `#topbar` was replaced by `<nav id="rail">`: a column of small
  translucent 44x44 glass squares down the left edge, each one its own piece of glass (gap 5px,
  `#rail` itself is `pointer-events:none`, only the squares catch taps) so the map runs full-bleed
  and a tap beside a square still drops a pin. Order: pin count, GPS, Draw, **Pen**, Share, Layers,
  Events, Compass, Grid, zoom, then ☰ (`margin-top:auto` → bottom).
- **Pin counter is now a square with just a number** (`#rail-count` → `#count`): "12", or "9/12"
  while a filter is on; the words live in the tooltip (`updateCount()` in pins.js). The Supabase sync
  dot still sits in its top-right corner.
- **Leaflet's zoom control was moved into the rail** (`#rail-zoom` in map.js: `zoomControl.addTo(map)`
  then `appendChild(zoomControl.getContainer())`), styled as one glass tile 44px wide.
- **Menu sheet re-anchored** to the bottom-left (above the ☰ square) instead of under the old header.
- **New PEN tool (`www/js/features/pen.js`, loaded right after lines.js)** - a *separate* option from
  Draw: Draw = one vertex per tap (corners), Pen = drag your finger and the path is recorded as one
  line. Implementation: a transparent `#pen-surface` sheet (z-index 950, `touch-action:none`) covers
  the map only while the pen is on, so Leaflet never pans/zooms mid-stroke; pointer capture keeps the
  stroke alive over popups/the rail. Points are sampled at ≥4px / ≥1.2m, then **Douglas-Peucker**
  (4 m tolerance) thins them, and a stroke whose ends meet within 12% of its length is saved
  `closed` (circled an area). Strokes are ordinary `lines` entries (`freehand:true`, cyan) so popups,
  colours, photos/messages, sharing and group sync need no changes. `#pen-bar` (PEN / Undo / Done);
  Undo removes the stroke in progress first, then the last saved freehand line of this session.
- Guards updated for the new ids (`#rail`, `#pen-bar` in `NO_PIN_TAP` + the draw-mode bar test);
  `.xt-modal` top offset 60→12px since nothing sits above it any more.
- versionCode 7 / versionName 1.1.4.

### v1.2.0 (2026-12-05) - Wi-Fi/Data GPS, Last GPS marker, darker accurate tracks, Google Drive Sync + Auto-sync toggle + 10m GPS sharing
- **GPS over Wi-Fi & mobile data (`gps.js`)**: `BackgroundGeolocation.start` now sets `networkFallback: true`, `distanceFilter: 2`, `minIntervalMs: 1000`. Also runs a foreground `@capacitor/geolocation` FusedLocationProvider assist so indoor Wi-Fi/data locks happen immediately without waiting 20s; tight GPS (`<= 25m`) automatically overrides coarser network fixes. `locateOnce()` falls back to Wi-Fi/data (`enableHighAccuracy: false`) when high-accuracy times out. Added `ACCESS_WIFI_STATE` in `AndroidManifest.xml`.
- **Last GPS connection marker (`gps.js`, `storage.js`, `style.css`)**: persisted in `KEYS.lastGps` (`xt.lastgps.v1`). Shown as an amber ring beacon (`Last GPS · HH:MM`) on startup, whenever GPS is off, or when tracking loses signal for > 25s. Tapping opens coordinates, MGRS, accuracy, source (GPS vs Wi-Fi/Data), Navigate, and Clear.
- **Darker & more accurate movement lines (`gps.js`, `share.js`)**: solid dark ink/navy polylines (`#040a14` active / `#0b192e` saved, opacity 1.0 / 0.96, weight 5.5 / 4.8) with subtle contrast rim (friends: deep purple `#3b0764`), removing faint `opacity: 0.6` and `'1 7'` dots. Added accuracy-weighted 2D Kalman smoothing (`filterTrackPoint`), accuracy gating (`<= 38m` GPS / `<= 150m` Wi-Fi/data), teleport spike rejection, adaptive min-step distance (`2.5m` on tight GPS), and Douglas-Peucker thinning (`simplifyTrackPts`, 6-decimal precision) in `packTrack()`.
- **Google Drive Sync (`google-sync/Code.gs`, `SETUP_GOOGLE.md`, `www/js/features/sync-google.js`, `group.js`, `settings.js`)**: replaced Supabase sync with a 1-file Google Apps Script Web App backed by `XTactics Sync/GROUP_<CODE>/` in Google Drive (one JSON file per member, zero CORS preflight via `text/plain`).
  - Explicit **Upload map data** and **Download map data** buttons in **Menu → Group & Google sync**.
  - **Auto-sync map data** toggle (`Settings.autoSync`) in both Settings and Group panel (when off, strictly manual upload/download).
  - **Share my GPS location (~10 min)** toggle (`Settings.shareLoc`) + **Send now** button + friends' live location markers (`LOC-<id>`) with Navigate action and Locate button in the member list.
  - 1-tap **Copy invite** / **Paste invite** (works in Group panel and Menu → Paste link).
- versionCode 8 / versionName 1.2.0.

### v1.2.1 (2026-12-05) - Passcode-protected multiple groups & manual-only default
- **Passcode-protected multi-group backend (`google-sync/Code.gs` v2)**: every group (`GROUP_<SLUG>/meta.json`) stores a SHA-256 `passHash` and requires the exact passcode on `joinGroup`, `upload`, `download`, `members`, `updateLocation`, and `leaveGroup`. Separate groups are completely isolated.
- **Manual-only default (`storage.js`, `sync-google.js`, `group.js`, `settings.js`)**: `autoSync` and `shareLoc` both default to `false`. Connecting, creating, joining, or switching groups NEVER uploads map data or shares your GPS location automatically — only when you explicitly click **Upload map data** / **Download map data** / **Send location** or turn the toggles ON.
- **Multi-group switcher (`group.js`, `storage.js`)**: `Settings.gdSavedGroups` remembers groups you join so you can switch between separate groups (e.g. `admin` and `Group`) in 1 tap.
- versionCode 9 / versionName 1.2.1.

### v1.2.2 (2026-12-05) - Native hardware compass fix, Find Friend / Find Pin navigation, real-time elevation HUD
- **Native Android Compass (`CompassSensorPlugin.java`, `MainActivity.java`, `compass.js`)**: added a native Capacitor plugin using `Sensor.TYPE_ROTATION_VECTOR` (hardware magnetometer+gyro+accelerometer fusion, with accel+mag fallback), full tilt & screen-rotation compensation, and True North magnetic declination via `GeomagneticField`.
- **Web compass & dial fixes (`compass.js`, `index.html`, `style.css`)**: stopped relative `deviceorientation` events from overwriting `deviceorientationabsolute`, added 3D tilt compensation, 60fps `requestAnimationFrame` circular-smoothed needle/dial, clean whole-number NATO mils outer ring (fixed `.3`/`.7` decimals), upright cardinal labels, turn guidance (`TURN LEFT / TURN RIGHT / ON HEADING`), and balanced 2-column card layout (`CURRENT GRID`, `REAL-TIME ELEVATION`, `CURRENT SPEED`, `CURRENT TIME`, `DISTANCE TO`, `BEARING TO`, `TIME TO`).
- **Find Friend / Find Pin / Coords in Compass (`compass.js`, `pins.js`)**: added one-tap **Find friend** (dynamically follows a friend's live shared location by `uid`), **Find pin** (sorted by distance), **Tap map**, and **Coords** right inside the Compass, plus a **Compass** navigate button on every pin popup. Compass also acquires live location even when GPS track recording is off.
- **Real-time Elevation (`gps.js`, `index.html`, `style.css`)**: shows real-time elevation in feet both in the Compass (`REAL-TIME ELEVATION`) and as an always-visible map HUD pill (`#elev-hud`, bottom-right, tap to refresh), using GPS altitude when available and automatic cached Open-Meteo / USGS DEM terrain elevation fallback when GPS altitude is absent.
- versionCode 10 / versionName 1.2.2.

## Not tested yet (needs a real phone)
Rail squares one-handed (reach for ☰ at the bottom), pen strokes on a real finger drag (the sheet
must not fight scrolling), Deep link tap, Share → XTactics, contacts picker, SMS composer (try "," vs ";" separator in Settings on Samsung),
notifications/exact alarms, share sheet, QR scanning with a camera, background GPS, live Supabase.

## Known limits / ideas
- `xtactics://` links are not tappable inside most SMS apps → use Share → XTactics / Paste, or host
  `web-link/index.html` on https (Firebase Hosting/GitHub Pages) and set it in Settings → Link page.
- Big shares (many tracks) make long links; QR only up to ~2,300 chars. Tracks are thinned to ≤400 points in links.

## 2026-12-02 evening – contacts permission fix (v1.0.1 / versionCode 2)

Jordan's Samsung showed `Could not open contacts: Missing the following permissions in AndroidManifest.xml: android.permission.WRITE_CONTACTS` and never asked for permission.

Cause: `@capacitor-community/contacts` declares one alias, `contacts`, that includes **both** `READ_CONTACTS` and `WRITE_CONTACTS` (the plugin manifest itself is empty). Capacitor refuses to show the system prompt unless every permission in the alias is in the *app* manifest. v1.0.0 only declared READ, so the request failed immediately. The app still only *reads* a picked contact; it never writes one.

Changes:
- `AndroidManifest.xml`: added `WRITE_CONTACTS`. Also declared (already merged from plugins, now explicit so this class of bug can't recur): `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION`, `VIBRATE`, `ACCESS_NETWORK_STATE`. `POST_NOTIFICATIONS`, location, `INTERNET`, `READ_CONTACTS` were already there. No Camera plugin is used (photos go through the system file picker), so `CAMERA` is not declared.
- Alert list: still calls `requestPermissions()` before `pickContact()` so Android shows the Contacts prompt. If the user denies it, or has permanently denied it, a short note and **Open app settings** appear; typing a number still works.
- Tiny local plugin `AppSettingsPlugin` (registered in `MainActivity`) opens this app's system settings page.
- Reminders: clearer toast if notifications stay off.
- Version bumped to **1.0.1** (`versionCode` 2) so it installs over 1.0.0 with the same debug key.
