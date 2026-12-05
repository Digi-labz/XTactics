// XTactics - on-device storage (localStorage inside the app's WebView).
// Everything stays on THIS phone. Nothing is bundled in the APK, so a fresh
// install starts empty and asks the new user to create a profile.
'use strict';

const KEYS = {
  profile: 'xt.profile.v1',     // {id, username, callsign, color, created}
  pins: 'xt.pins.v1',
  lines: 'xt.lines.v1',
  tracks: 'xt.tracks.v1',
  lastGps: 'xt.lastgps.v1',     // {lat, lng, t, acc, alt, src} last known GPS/location connection
  route: 'xt.route.v1',
  layers: 'xt.layers.v1',       // shared layers: {senderId: {id, name, callsign, visible, last}}
  view: 'xt.view.v1',           // {filter, tags, global, labels, base, gps, showTracks}
  alerts: 'xt.alertlist.v1',    // [{name, phone}] people texted by the Alert button
  settings: 'xt.settings.v1',   // {mode:'links'|'google', gdUrl, gdGroup, gdGroupName, autoSync, shareLoc, linkHost, smsSep}
  tomb: 'xt.tombstones.v1'      // uids of my shared items I deleted (sent along so friends drop them too)
};

const Store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  },
  /** Returns false when the phone's storage quota is full. */
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  },
  remove(key) { try { localStorage.removeItem(key); } catch (e) {} }
};

// view options (small, saved together)
const View = Object.assign(
  { filter: 'all', tags: false, global: true, labels: true, base: 'sat', gps: false, showTracks: true },
  Store.get(KEYS.view, {})
);
function saveView() { Store.set(KEYS.view, View); }

const Settings = Object.assign(
  {
    mode: 'links',
    gdUrl: '',
    gdGroup: '',
    gdGroupName: '',
    gdGroupPass: '',
    gdSavedGroups: [],
    autoSync: false,
    shareLoc: false,
    linkHost: '',
    smsSep: ','
  },
  Store.get(KEYS.settings, {})
);
if (!Array.isArray(Settings.gdSavedGroups)) Settings.gdSavedGroups = [];
// Migrate legacy 'supabase' mode cleanly to 'links' until Google Drive sync URL is set
if (Settings.mode === 'supabase') Settings.mode = Settings.gdUrl ? 'google' : 'links';
function saveSettings() { Store.set(KEYS.settings, Settings); }
