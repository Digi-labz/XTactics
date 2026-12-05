// XTactics - shared helpers (loaded first; plain globals, no bundler).
'use strict';

/** Escape text for safe use inside innerHTML. */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Short unique id, e.g. uid('P') -> "Pm3x9k2abcde". Used to match items across phones. */
function uid(prefix) {
  return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

/** document.getElementById shortcut. */
function $(id) { return document.getElementById(id); }

/** Create an element: el('button', 'cls', 'text'). */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Capacitor plugin by name, or null in a plain browser. */
function cap(name) {
  const P = window.Capacitor && window.Capacitor.Plugins;
  return (P && P[name]) || null;
}
function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

// ---------------------------------------------------------------- distance / format
function haversineMi(a, b) {
  const R = 3958.8, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
function fmtDist(mi) {
  if (mi < 0.1) return Math.round(mi * 5280) + ' ft';
  if (mi < 10) return mi.toFixed(1) + ' mi';
  return Math.round(mi) + ' mi';
}
function fmtFt(m) { return Math.round(m * 3.28084).toLocaleString() + ' ft'; }
function fmtCoord(lat, lng) { return lat.toFixed(5) + ', ' + lng.toFixed(5); }
function shortDate(ts) {
  return ts ? new Date(ts).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }) : '';
}
function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

/** "2d 4h", "3h 12m", "4m 09s" until ts (negative -> "LIVE"/"ended"). */
function fmtCountdown(ts, now) {
  let s = Math.round((ts - (now || Date.now())) / 1000);
  const past = s < 0;
  s = Math.abs(s);
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  const txt = d ? d + 'd ' + h + 'h' : h ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + 'm ' + String(sec).padStart(2, '0') + 's';
  return past ? txt + ' ago' : 'T-' + txt;
}

/** Google Maps link that works for anyone (no app needed) and zooms in on the spot. */
function mapsLink(lat, lng) {
  return 'https://www.google.com/maps?q=' + lat.toFixed(6) + ',' + lng.toFixed(6) + '&z=17';
}

// ---------------------------------------------------------------- small UI feedback
let toastTimer = null;
function toast(msg, ms) {
  let t = $('xt-toast');
  if (!t) { t = el('div'); t.id = 'xt-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2800);
}

// tiny retro sound effects (taps while drawing)
const SFX = {
  vertex: new Audio('assets/sfx/vertex.wav'),
  done: new Audio('assets/sfx/line_done.wav')
};
function sfx(name) {
  try { const a = SFX[name]; if (a) { a.currentTime = 0; a.play().catch(() => {}); } } catch (e) { /* audio not allowed yet */ }
}

/** Copy text to the clipboard (works in the Android WebView and desktop browsers). */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* fall back */ }
  const ta = el('textarea');
  ta.value = text;
  ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}

/** Open an external URL (sms:, geo:, https:) with the phone's own app. */
function openExternal(url) {
  // Capacitor hands non-app URLs to Android as an ACTION_VIEW intent.
  window.location.href = url;
}

/** Open this app's page in Android settings (Permissions, notifications, etc.). */
function openAppSettings() {
  const A = cap('AppSettings');
  if (A && A.open) { A.open().catch(() => toast('Open Android Settings → Apps → XTactics → Permissions')); return; }
  toast('Open Android Settings → Apps → XTactics → Permissions', 5000);
}
