// XTactics - GPS tracking (foreground + native background plugin + Wi-Fi/data fallback),
// last GPS connection marker, dark high-accuracy movement tracks, and elevation profile.
// Tracks: {uid, name, pts:[{lat,lng,t,alt,acc?}], owner, ownerId, ts, upd, src?, photos[], msgs[]}
'use strict';

const GPS_COLOR = '#0b192e';          // dark navy-charcoal track core (high contrast on topo + sat)
const GPS_ACTIVE_COLOR = '#040a14';   // deepest ink-black for active movement track
const GPS_FRIEND_COLOR = '#3b0764';   // dark royal purple for friends' tracks
const GPS_MIN_METERS = 2.5;           // tighter curve capture on good GPS
const GPS_MAX_GAP_SEC = 60;           // a longer gap starts a new track segment
const GPS_STALE_MS = 25000;           // after 25s with no fix, show "last GPS connection" marker
const GPS_TRACK_MAX_ACC = 38;         // max accuracy (m) for standard GPS track points
const GPS_NET_TRACK_MAX_ACC = 150;    // max accuracy (m) when falling back to Wi-Fi / mobile data

let tracks = [];
function loadTracks() {
  tracks = Store.get(KEYS.tracks, []);
  if (!Array.isArray(tracks)) tracks = [];
  tracks = tracks.filter(t => t && Array.isArray(t.pts) && t.pts.length >= 1);
  tracks.forEach(normalizeTrack);
}
function normalizeTrack(t) {
  t.uid = t.uid || uid('T');
  t.owner = t.owner || 'Unknown';
  t.ts = t.ts || (t.pts[0] && t.pts[0].t) || null;
  t.upd = t.upd || t.ts || 0;
  t.name = t.name || ('Track ' + shortDate(t.ts));
  t.photos = Array.isArray(t.photos) ? t.photos : [];
  t.msgs = Array.isArray(t.msgs) ? t.msgs : [];
  return t;
}
function newTrack(startTs, pts) {
  return Object.assign({ uid: uid('T'), name: 'Track ' + shortDate(startTs), pts: pts || [], photos: [], msgs: [] }, ownerStamp(), { ts: startTs });
}

// ---------------------------------------------------------------- persisted last GPS fix & real-time elevation
let lastGpsFix = null;      // {lat, lng, t, acc, alt, src:'gps'|'net'} persisted across restarts
let lastGpsMarker = null;   // map marker showing where you last had a GPS connection
let lastGpsSaveTimer = null;
let liveElev = null;        // { m, ft, src:'gps'|'dem', lat, lng, t }
const elevCache = new Map();
let elevFetchInFlight = '';

function getBestLocation() {
  return lastSeen || lastGpsFix || null;
}

function getBestElevation() {
  const loc = getBestLocation();
  if (loc && typeof loc.alt === 'number' && isFinite(loc.alt) && loc.alt !== 0) {
    return { m: loc.alt, ft: loc.alt * 3.28084, src: 'GPS' };
  }
  if (liveElev && typeof liveElev.m === 'number' && isFinite(liveElev.m)) {
    return { m: liveElev.m, ft: liveElev.ft, src: liveElev.src === 'dem' ? 'DEM' : 'GPS' };
  }
  return null;
}

/** Real-time terrain elevation lookup (USGS 10m DEM -> Open-Meteo fallback), cached per ~25m cell. */
async function updateTerrainElevation(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return;
  const key = lat.toFixed(4) + ',' + lng.toFixed(4);
  if (elevCache.has(key)) {
    const cached = elevCache.get(key);
    liveElev = Object.assign({}, cached, { lat, lng, t: Date.now() });
    paintElevHud();
    return;
  }
  if (elevFetchInFlight === key) return;
  elevFetchInFlight = key;
  try {
    let ft = null;
    // 1. Open-Meteo Elevation API (fast ~150ms, worldwide Copernicus DEM, CORS-friendly)
    try {
      const r1 = await fetch('https://api.open-meteo.com/v1/elevation?latitude=' + encodeURIComponent(lat.toFixed(5)) + '&longitude=' + encodeURIComponent(lng.toFixed(5)));
      if (r1.ok) {
        const j1 = await r1.json();
        const m = j1 && Array.isArray(j1.elevation) ? parseFloat(j1.elevation[0]) : NaN;
        if (isFinite(m) && m > -500 && m < 9000) ft = m * 3.28084;
      }
    } catch (e) {}
    // 2. Fallback: USGS National Map EPQS (US 10m DEM in feet)
    if (ft == null) {
      try {
        const r2 = await fetch('https://epqs.nationalmap.gov/v1/json?x=' + encodeURIComponent(lng.toFixed(6)) + '&y=' + encodeURIComponent(lat.toFixed(6)) + '&wkid=4326&units=Feet');
        if (r2.ok) {
          const j2 = await r2.json();
          const v = j2 && j2.value != null ? parseFloat(j2.value) : NaN;
          if (isFinite(v) && v > -1500 && v < 30000) ft = v;
        }
      } catch (e) {}
    }
    if (ft != null) {
      const rec = { ft: ft, m: ft / 3.28084, src: 'dem' };
      elevCache.set(key, rec);
      if (elevCache.size > 200) elevCache.delete(elevCache.keys().next().value);
      liveElev = Object.assign({}, rec, { lat, lng, t: Date.now() });
      if (lastGpsFix && (lastGpsFix.alt == null || lastGpsFix.alt === 0)) {
        lastGpsFix.alt = rec.m;
        saveLastGps(false);
      }
      if (elevBase == null) elevBase = rec.m;
      paintElevHud();
      paintGpsInfo();
      if (typeof cmpPaintCards === 'function') cmpPaintCards();
    }
  } finally {
    if (elevFetchInFlight === key) elevFetchInFlight = '';
  }
}

function paintElevHud() {
  const hud = $('elev-hud');
  if (!hud) return;
  const ev = getBestElevation();
  if (!ev) {
    const loc = getBestLocation();
    hud.textContent = loc ? '\u25b2 ELEV \u2026' : '\u25b2 ELEV \u2014';
    hud.classList.toggle('hidden', !loc && !gpsOn);
    return;
  }
  hud.classList.remove('hidden');
  hud.textContent = '\u25b2 ' + Math.round(ev.ft).toLocaleString() + ' ft' + (ev.src ? ' ' + ev.src : '');
}

function loadLastGps() {
  const f = Store.get(KEYS.lastGps, null);
  if (f && typeof f.lat === 'number' && typeof f.lng === 'number' && isFinite(f.lat) && isFinite(f.lng)) {
    lastGpsFix = f;
  }
}
function saveLastGps(immediate) {
  if (!lastGpsFix) { Store.remove(KEYS.lastGps); return; }
  if (immediate) {
    clearTimeout(lastGpsSaveTimer);
    Store.set(KEYS.lastGps, lastGpsFix);
    return;
  }
  if (lastGpsSaveTimer) return;
  lastGpsSaveTimer = setTimeout(() => {
    lastGpsSaveTimer = null;
    if (lastGpsFix) Store.set(KEYS.lastGps, lastGpsFix);
  }, 4000);
}
function fmtAgo(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ' + (m % 60) + 'm ago';
  return Math.floor(h / 24) + 'd ago';
}

let gpsOn = false;
let drainTimer = null;       // interval for draining the background log
let staleTimer = null;       // watches for GPS signal loss to reveal last-connection marker
let gpsWatch = null;         // foreground Capacitor Geolocation / browser watch id
let gpsNetWatch = null;      // secondary Wi-Fi / data watch id when BackgroundGeolocation is running
let gpsTrack = null;         // the segment being recorded right now
let gpsMarker = null;        // live position dot
let gpsAcc = null;           // live accuracy circle
let lastSeen = null;         // most recent position in this session (also read by compass/gotagrid)
let lastGoodGpsAt = 0;       // timestamp of most recent tight GPS fix (acc <= 25m)
let gpsPinged = false;
let gpsSeenSinceSave = 0;
let gpsErrCount = 0;
let gpsBg = false;           // true = using the native background plugin
let logCursor = 0;           // last BackgroundGeolocation location-log id drained
let elevBase = null;         // altitude (m) when tracking started, for +/- readout

// ---------------------------------------------------------------- Kalman-style track smoother
// Smooths GPS multipath jitter while keeping turns accurate when signal is strong.
const kf = { lat: null, lng: null, varM2: 0, t: 0 };
function resetKalman() { kf.lat = null; kf.lng = null; kf.varM2 = 0; kf.t = 0; }
function filterTrackPoint(raw) {
  const acc = Math.max(3, Math.min(150, raw.acc || 15));
  const measVar = acc * acc;
  if (kf.lat == null || !kf.t || raw.t < kf.t || (raw.t - kf.t) > GPS_MAX_GAP_SEC * 1000) {
    kf.lat = raw.lat; kf.lng = raw.lng; kf.varM2 = measVar; kf.t = raw.t;
    return { lat: raw.lat, lng: raw.lng, t: raw.t, alt: raw.alt, acc: raw.acc };
  }
  const dt = Math.max(0.2, (raw.t - kf.t) / 1000);
  // Process noise grows faster when moving so turns aren't lagged
  const spd = typeof raw.speedMs === 'number' && raw.speedMs > 0.4 ? raw.speedMs : 2.2;
  const qPerSec = Math.max(3.5, spd * spd * 0.9);
  kf.varM2 += dt * qPerSec;
  const k = kf.varM2 / (kf.varM2 + measVar);
  kf.lat += k * (raw.lat - kf.lat);
  kf.lng += k * (raw.lng - kf.lng);
  kf.varM2 = (1 - k) * kf.varM2;
  kf.t = raw.t;
  return { lat: kf.lat, lng: kf.lng, t: raw.t, alt: raw.alt, acc: raw.acc };
}

const trackLayer = L.layerGroup();
const gpsInfo = document.getElementById('gps-info');
const gpsText = document.getElementById('gps-text');

function saveTracks() {
  if (Store.set(KEYS.tracks, tracks)) { if (typeof Sync !== 'undefined') Sync.queuePush(); return true; }
  tracks = tracks.slice(-3);  // quota: drop the oldest tracks
  Store.set(KEYS.tracks, tracks);
  toast('Track storage full - oldest tracks removed');
  return false;
}
let trackSaveTimer = null;
function saveTracksSoon() {
  clearTimeout(trackSaveTimer);
  trackSaveTimer = setTimeout(saveTracks, 2500);
}

function trackMiles(t) {
  let d = 0;
  for (let i = 1; i < t.pts.length; i++) d += haversineMi(t.pts[i - 1], t.pts[i]);
  return d;
}

// ---------------------------------------------------------------- elevation
function altStats(pts) {
  let gain = 0, loss = 0, hi = null, lo = null;
  let prev = null;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] && typeof pts[i].alt === 'number' && isFinite(pts[i].alt) ? pts[i].alt : null;
    if (a == null) continue;
    if (prev != null) { const d = a - prev; if (d > 0) gain += d; else loss -= d; }
    prev = a;
    if (hi == null || a > hi) hi = a;
    if (lo == null || a < lo) lo = a;
  }
  return gain || loss || hi != null ? { gain: gain, loss: loss, hi: hi, lo: lo } : null;
}

function elevSeries(pts) {
  const out = [];
  let last = null;
  pts.forEach(p => {
    if (typeof p.alt === 'number' && isFinite(p.alt)) { last = p.alt; out.push(p.alt); }
    else if (last != null) out.push(last);
  });
  return out;
}

function buildElevSpark(pts) {
  const s = elevSeries(pts);
  if (s.length < 2) return null;
  const wrap = document.createElement('div');
  wrap.className = 'tk-elev';
  const c = document.createElement('canvas');
  c.width = 240; c.height = 46;
  wrap.appendChild(c);
  const st = document.createElement('div');
  st.className = 'tk-elev-cap';
  const as = altStats(pts);
  st.textContent = 'elev ' + fmtFt(Math.min.apply(null, s)) + ' \u2013 ' + fmtFt(Math.max.apply(null, s)) +
    (as ? ' \u00b7 \u2191' + fmtFt(as.gain) + ' \u2193' + fmtFt(as.loss) : '');
  wrap.appendChild(st);
  const g = c.getContext('2d');
  const min = Math.min.apply(null, s), max = Math.max.apply(null, s);
  const rng = Math.max(1, max - min);
  const X = i => i * (c.width / (s.length - 1));
  const Y = v => c.height - 3 - ((v - min) / rng) * (c.height - 8);
  g.beginPath();
  g.moveTo(X(0), c.height);
  s.forEach((v, i) => g.lineTo(X(i), Y(v)));
  g.lineTo(X(s.length - 1), c.height);
  g.closePath();
  g.fillStyle = 'rgba(56,189,248,0.16)';
  g.fill();
  g.beginPath();
  s.forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(0), Y(v)));
  g.strokeStyle = '#38bdf8';
  g.lineWidth = 1.5;
  g.stroke();
  return wrap;
}

const trackObjs = new Map(); // uid -> { halo, line, hit }

function drawTracks() {
  trackLayer.clearLayers();
  trackObjs.clear();
  // "Track lines" menu toggle: GPS can keep recording while the lines are hidden
  if (!View.showTracks) { if (map.hasLayer(trackLayer)) map.removeLayer(trackLayer); return; }
  tracks.filter(itemVisible).forEach(t => {
    if (t.pts.length < 2) return;
    addTrackLayers(t);
  });
  if (map.hasLayer(trackLayer)) { if (!tracks.length) map.removeLayer(trackLayer); }
  else if (tracks.length) trackLayer.addTo(map);
}

function addTrackLayers(t) {
  const latlngs = t.pts.map(p => [p.lat, p.lng]);
  const cur = (t === gpsTrack);
  // Subtle light contrast rim underneath so a very dark line stays sharp over dark forest imagery too
  const halo = L.polyline(latlngs, {
    color: t.src ? '#e9d5ff' : '#e2e8f0',
    weight: cur ? 8 : 7,
    opacity: 0.42,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false
  });
  // Bold, dark, solid movement line (no faint dotted fadeout)
  const pl = L.polyline(latlngs, {
    color: t.src ? GPS_FRIEND_COLOR : (cur ? GPS_ACTIVE_COLOR : GPS_COLOR),
    weight: cur ? 5.5 : 4.8,
    opacity: cur ? 1.0 : 0.96,
    lineCap: 'round',
    lineJoin: 'round'
  });
  // invisible fat line so tracks are easy to tap on a phone
  const hit = L.polyline(latlngs, { weight: 26, opacity: 0, fill: false, lineCap: 'round' });
  const popupOpts = { className: 'tk-popup', autoPanPadding: [16, 90] };
  pl.bindPopup(() => trackPopupHtml(t), popupOpts);
  hit.bindPopup(() => trackPopupHtml(t), popupOpts);
  halo.addTo(trackLayer);
  hit.addTo(trackLayer);
  pl.addTo(trackLayer);
  trackObjs.set(t.uid, { halo, line: pl, hit });
}

// live update while tracking: move the existing line instead of rebuilding it,
// so an open popup (or a tap in progress) is never destroyed by new GPS points
function updateTrackLine(t) {
  if (t.pts.length < 2) return;
  const ent = trackObjs.get(t.uid);
  if (!ent) { drawTracks(); return; }
  const latlngs = t.pts.map(p => [p.lat, p.lng]);
  ent.halo.setLatLngs(latlngs);
  ent.line.setLatLngs(latlngs);
  ent.hit.setLatLngs(latlngs);
}

function refreshTrackPopup(t) {
  const ent = trackObjs.get(t.uid);
  const pl = ent && (ent.line.isPopupOpen && ent.line.isPopupOpen() ? ent.line : ent.hit);
  if (pl && pl.isPopupOpen()) pl.setPopupContent(trackPopupHtml(t));
}

function trackPopupHtml(t) {
  const div = document.createElement('div');
  div.className = 'pin-pop';

  const nameInp = document.createElement('input');
  nameInp.className = 'pin-name-input';
  nameInp.placeholder = 'Name this track';
  nameInp.value = t.name || '';
  nameInp.addEventListener('change', () => {
    t.name = nameInp.value.trim();
    touch(t);
    saveTracks();
    refreshTrackPopup(t);
  });
  div.appendChild(nameInp);

  const own = document.createElement('div');
  own.className = 'pin-owner';
  own.textContent = ((t.owner || 'Unknown') + (t.ts ? ' \u00b7 ' + new Date(t.ts).toLocaleString() : '')) + (isMine(t) ? ' (you)' : '');
  if (isMine(t)) own.classList.add('mine');
  div.appendChild(own);

  const stats = document.createElement('div');
  stats.className = 'line-stats';
  stats.textContent = fmtDist(trackMiles(t)) + ' \u00b7 ' + t.pts.length + ' pts';
  div.appendChild(stats);

  const spark = buildElevSpark(t.pts);
  if (spark) div.appendChild(spark);

  div.appendChild(buildMsgSection(t, saveTracks, () => refreshTrackPopup(t)));

  const ph = buildPhotoSection(t, saveTracks, () => refreshTrackPopup(t));
  if (ph) div.appendChild(ph);

  const actions = document.createElement('div');
  actions.className = 'pin-actions';

  const addP = document.createElement('button');
  addP.innerHTML = TK_ICON.camera + '<span>Add photo</span>';
  addP.addEventListener('click', () => pickPhotos(t, saveTracks, () => refreshTrackPopup(t)));
  actions.appendChild(iconBtn('share', 'Share', 'xt-accent', () => openShare({ tracks: [t] })));
  actions.appendChild(addP);

  const del = document.createElement('button');
  del.className = 'del';
  del.innerHTML = TK_ICON.trash + '<span>Delete</span>';
  del.addEventListener('click', () => {
    if (!window.confirm('Delete this track segment (' + fmtDist(trackMiles(t)) + ')?')) return;
    tracks = tracks.filter(x => x !== t);
    if (isMine(t) && (t.shared || Settings.gdGroup)) rememberDeleted(t.uid);
    if (t === gpsTrack) gpsTrack = null;
    saveTracks();
    drawTracks();
    paintGpsInfo();
    map.closePopup();
  });
  actions.appendChild(del);

  div.appendChild(actions);
  return div;
}

/** Menu toggle: show/hide recorded track lines (GPS keeps recording either way). */
function toggleTrackLines() {
  View.showTracks = !(View.showTracks !== false);
  saveView();
  const b = $('tracks-btn');
  if (b) b.classList.toggle('on', View.showTracks !== false);
  drawTracks();
  toast(View.showTracks !== false ? 'Track lines shown' : 'Track lines hidden (GPS still records)');
}

// ---------------------------------------------------------------- last GPS connection marker
function lastGpsIcon() {
  return L.divIcon({
    className: 'tk-lastgps-wrap',
    html: '<span class="tk-lastgps" title="Last GPS connection"></span>',
    iconSize: [22, 22],
    iconAnchor: [11, 11]
  });
}

function lastGpsPopupHtml() {
  const f = lastGpsFix;
  const div = el('div', 'pin-pop');
  div.appendChild(el('div', 'xt-ev-head', 'LAST GPS CONNECTION'));
  if (!f) { div.appendChild(el('div', 'am-note', 'No saved GPS fix.')); return div; }
  const when = f.t ? new Date(f.t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Unknown time';
  const modeLbl = f.src === 'net' ? 'Wi-Fi / Data' : 'GPS';
  div.appendChild(el('div', 'line-stats', when + ' (' + fmtAgo(f.t) + ')'));
  const sig = el('div', 'am-note mono');
  sig.textContent = modeLbl + (f.acc ? ' \u00b7 \u00b1' + Math.round(f.acc) + ' m' : '') + (typeof f.alt === 'number' ? ' \u00b7 ALT ' + fmtFt(f.alt) : '');
  div.appendChild(sig);
  if (typeof GRID !== 'undefined' && GRID.mgrsFromLatLon) {
    const m = GRID.mgrsFromLatLon(f.lat, f.lng, 4);
    if (m) div.appendChild(el('div', 'am-note mono', 'MGRS ' + m));
  }
  const co = el('div', 'xt-coords');
  const ct = el('button', 'xt-coord-txt', fmtCoord(f.lat, f.lng));
  ct.addEventListener('click', async () => toast((await copyText(fmtCoord(f.lat, f.lng))) ? 'Coordinates copied' : fmtCoord(f.lat, f.lng)));
  const gm = el('button', 'xt-mini', 'Maps');
  gm.addEventListener('click', () => openExternal(mapsLink(f.lat, f.lng)));
  co.append(ct, gm);
  div.appendChild(co);

  const acts = el('div', 'pin-actions');
  acts.appendChild(iconBtn('map', 'Navigate', 'xt-accent', () => {
    map.closePopup();
    if (window.Compass) { Compass.setTarget(f.lat, f.lng, 'Last GPS'); openCompass(); }
  }));
  acts.appendChild(iconBtn('trash', 'Clear', 'del', () => {
    lastGpsFix = null;
    saveLastGps(true);
    map.closePopup();
    renderLastGpsMarker();
    paintGpsInfo();
    toast('Last GPS marker cleared');
  }));
  div.appendChild(acts);
  return div;
}

function isGpsLiveNow() {
  return gpsOn && !!lastSeen && (Date.now() - lastSeen.t) <= GPS_STALE_MS;
}

/** Show the Last GPS Connection marker whenever we have a saved fix and aren't actively locked live. */
function renderLastGpsMarker() {
  const showLast = !!lastGpsFix && !isGpsLiveNow();
  if (!showLast) {
    if (lastGpsMarker) { lastGpsMarker.remove(); lastGpsMarker = null; }
    return;
  }
  const tm = lastGpsFix.t ? new Date(lastGpsFix.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const lbl = 'Last GPS' + (tm ? ' \u00b7 ' + tm : '');
  if (!lastGpsMarker) {
    lastGpsMarker = L.marker([lastGpsFix.lat, lastGpsFix.lng], {
      icon: lastGpsIcon(),
      zIndexOffset: 1150
    }).addTo(map);
    lastGpsMarker.bindPopup(() => lastGpsPopupHtml(), POPUP_OPTS);
    lastGpsMarker.bindTooltip(esc(lbl), { permanent: true, direction: 'bottom', offset: [0, 8], className: 'tk-label tk-lastgps-lbl' });
  } else {
    lastGpsMarker.setLatLng([lastGpsFix.lat, lastGpsFix.lng]);
    lastGpsMarker.setTooltipContent(esc(lbl));
  }
}

function paintGpsInfo() {
  const show = gpsOn || tracks.length > 0 || !!lastGpsFix;
  gpsInfo.classList.toggle('hidden', !show);
  const vis = tracks.filter(itemVisible);
  const mi = vis.reduce((m, t) => m + trackMiles(t), 0);
  const pts = vis.reduce((m, t) => m + t.pts.length, 0);
  const live = isGpsLiveNow();
  let prefix = '';
  if (gpsOn) {
    if (live) {
      const mode = lastSeen.src === 'net' ? 'NET' : 'GPS';
      const accTxt = lastSeen.acc ? ' \u00b1' + Math.round(lastSeen.acc) + 'm' : '';
      prefix = mode + ' ON' + accTxt + ' \u00b7 ';
    } else if (lastGpsFix) {
      prefix = 'GPS LOST (last ' + fmtAgo(lastGpsFix.t) + ') \u00b7 ';
    } else {
      prefix = 'GPS SEARCHING \u00b7 ';
    }
  } else if (tracks.length) {
    prefix = 'Track \u00b7 ';
  } else if (lastGpsFix) {
    prefix = 'Last GPS ' + fmtAgo(lastGpsFix.t);
  }
  gpsText.textContent = (gpsOn || tracks.length) ? (prefix + fmtDist(mi) + ' \u00b7 ' + pts + ' pts') : prefix;
  gpsText.classList.toggle('live', live);
  gpsText.classList.toggle('lost', gpsOn && !live);

  // live elevation readout: real-time alt (GPS or terrain DEM) + change since tracking started + gain/loss
  const el0 = document.getElementById('gps-elev');
  if (el0) {
    const parts = [];
    const ev = getBestElevation();
    if (ev) {
      parts.push('ELEV ' + Math.round(ev.ft).toLocaleString() + ' ft');
      if (elevBase != null && gpsOn) {
        const d = (ev.m - elevBase) * 3.28084;
        const rf = Math.round(Math.abs(d));
        if (rf >= 1) parts.push((d >= 0 ? '\u25b2' : '\u25bc') + rf + ' ft');
      }
    }
    const as = gpsTrack ? altStats(gpsTrack.pts) : null;
    if (as && (as.gain > 0.5 || as.loss > 0.5)) {
      parts.push('\u2191' + fmtFt(as.gain) + ' \u2193' + fmtFt(as.loss));
    }
    el0.textContent = parts.join('  ');
    el0.classList.toggle('hidden', !parts.length);
  }
  paintElevHud();
  const gb = document.getElementById('gps-btn');
  if (gb) gb.classList.toggle('on', gpsOn);
  const clr = document.getElementById('gps-clear');
  if (clr) clr.classList.toggle('hidden', !tracks.some(t => !t.src));
}

function meIcon(isNet) {
  return L.divIcon({
    className: 'tk-me-wrap',
    html: '<span class="tk-me' + (isNet ? ' net' : '') + '"></span>',
    iconSize: [18, 18],
    iconAnchor: [9, 9]
  });
}

function handlePos(p, err, fromNet) {
  // accept Capacitor Geolocation positions AND BackgroundGeolocation locations
  let here = null;
  if (p) {
    if (p.coords) here = {
      lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp || Date.now(),
      acc: p.coords.accuracy || null,
      alt: (typeof p.coords.altitude === 'number' && isFinite(p.coords.altitude)) ? p.coords.altitude : null,
      speedMs: (typeof p.coords.speed === 'number' && isFinite(p.coords.speed) && p.coords.speed >= 0) ? p.coords.speed : null
    };
    else if (typeof p.latitude === 'number') here = {
      lat: p.latitude, lng: p.longitude, t: p.time || Date.now(),
      acc: p.accuracy || p.horizontalAccuracy || null,
      alt: (typeof p.altitude === 'number' && isFinite(p.altitude)) ? p.altitude : null,
      speedMs: (typeof p.speed === 'number' && isFinite(p.speed) && p.speed >= 0) ? p.speed : null
    };
  }
  if (err || !here) { if (!fromNet) gpsFail(err || 'no position fix'); return; }
  if (!isFinite(here.lat) || !isFinite(here.lng)) return;

  const now = Date.now();
  // Classify whether this is a tight GPS fix vs coarser Wi-Fi / mobile data fix
  const isTightGps = typeof here.acc === 'number' && here.acc > 0 && here.acc <= 25;
  const isCoarseNet = !!fromNet || (typeof here.acc === 'number' && here.acc > 35);
  here.src = isCoarseNet && !isTightGps ? 'net' : 'gps';

  // If we have a fresh tight GPS fix within the last 12s, ignore coarser Wi-Fi/cell fixes
  if (isCoarseNet && lastGoodGpsAt && (now - lastGoodGpsAt) < 12000) return;
  if (isTightGps) lastGoodGpsAt = now;

  gpsErrCount = 0;
  lastSeen = here;
  lastGpsFix = { lat: here.lat, lng: here.lng, t: here.t || now, acc: here.acc, alt: here.alt, src: here.src };
  saveLastGps(false);
  renderLastGpsMarker();

  if (typeof here.alt === 'number' && isFinite(here.alt) && here.alt !== 0) {
    liveElev = { m: here.alt, ft: here.alt * 3.28084, src: 'gps', lat: here.lat, lng: here.lng, t: now };
    if (elevBase == null) elevBase = here.alt;
  } else {
    updateTerrainElevation(here.lat, here.lng);
  }
  paintElevHud();

  if (!gpsMarker) {
    gpsMarker = L.marker([here.lat, here.lng], { icon: meIcon(here.src === 'net'), interactive: false, keyboard: false, zIndexOffset: 1200 }).addTo(map);
  } else {
    gpsMarker.setLatLng([here.lat, here.lng]);
    gpsMarker.setIcon(meIcon(here.src === 'net'));
  }

  if (!gpsAcc) {
    gpsAcc = L.circle([here.lat, here.lng], {
      radius: Math.max(5, here.acc || 25), color: '#38bdf8', weight: 1, opacity: 0.45,
      fillColor: '#38bdf8', fillOpacity: 0.10, interactive: false
    }).addTo(map);
  } else {
    gpsAcc.setLatLng([here.lat, here.lng]);
    if (here.acc) gpsAcc.setRadius(Math.max(5, here.acc));
  }

  if (!gpsPinged) {
    gpsPinged = true;
    map.setView([here.lat, here.lng], Math.max(map.getZoom(), 15));
    toast(here.src === 'net' ? 'Location locked via Wi-Fi / data - tracking active' : 'GPS locked on - recording your track');
  }

  // Forward to 10-min group location sharer if active
  if (typeof Sync !== 'undefined' && Sync.maybePushLocation) Sync.maybePushLocation(here);

  if (gpsTrack) {
    const acc = here.acc || 20;
    const maxAcc = here.src === 'net' ? GPS_NET_TRACK_MAX_ACC : GPS_TRACK_MAX_ACC;
    // Gate very coarse spikes out of the drawn track line
    if (acc <= maxAcc) {
      const last = gpsTrack.pts[gpsTrack.pts.length - 1];
      if (!last) {
        const pt = filterTrackPoint(here);
        gpsTrack.pts.push(pt);
      } else {
        const rawMeters = haversineMi(last, here) * 1609.34;
        const gapSec = Math.max(0.1, (here.t - last.t) / 1000);
        const impliedSpeed = rawMeters / gapSec;
        // Reject impossible multipath teleport spikes
        const isSpike = (gapSec < 12 && impliedSpeed > 70) || (gapSec < 2 && rawMeters > 35 && acc > 18);
        if (!isSpike) {
          if (gapSec > GPS_MAX_GAP_SEC) {
            gpsTrack.end = last.t;
            resetKalman();
            const pt = filterTrackPoint(here);
            gpsTrack = newTrack(here.t, [pt]);
            tracks.push(gpsTrack);
          } else {
            const pt = filterTrackPoint(here);
            const meters = haversineMi(last, pt) * 1609.34;
            // Adaptive step distance: 2.5m on tight GPS, larger on Wi-Fi/data so jitter doesn't scribble
            const minStep = here.src === 'net'
              ? Math.max(15, Math.min(45, acc * 0.6))
              : Math.max(GPS_MIN_METERS, Math.min(10, acc * 0.35));
            if (meters >= minStep) {
              gpsTrack.pts.push(pt);
              touch(gpsTrack);
              if (++gpsSeenSinceSave >= 6) { gpsSeenSinceSave = 0; saveTracksSoon(); }
            }
          }
          if (gpsTrack.pts.length >= 2) updateTrackLine(gpsTrack);
        }
      }
    }
    paintGpsInfo();
  } else {
    paintGpsInfo();
  }
}

function gpsFail(err) {
  gpsErrCount++;
  const msg = err && err.message ? err.message : String(err);
  if (/denied|permission|unauthorized|source\s*error|not\s*available|denied origin/i.test(msg)) {
    if (gpsErrCount === 1) toast('Location permission needed - allow location for XTactics in Android settings');
  } else if (gpsErrCount === 1) {
    toast('Location: ' + msg);
  }
}

// drain points the native plugin logged while our WebView was asleep
async function drainLocationLog() {
  const P = window.Capacitor && window.Capacitor.Plugins;
  if (!gpsBg || !(P && P.BackgroundGeolocation)) return;
  try {
    let more = true;
    while (more) {
      const res = await P.BackgroundGeolocation.getLocationLog({ afterId: logCursor, limit: 1000 });
      const entries = (res && res.entries) || [];
      entries.forEach(en => {
        if (en.id > logCursor) logCursor = en.id;
        if (typeof en.latitude === 'number') handlePos(en, null, false);
      });
      more = entries.length >= 1000;
    }
    if (logCursor) await P.BackgroundGeolocation.clearLocationLog({ upToId: logCursor });
  } catch (e) { /* log not available - keep going */ }
}

// Fast Wi-Fi / mobile-data location helper using Android FusedLocationProvider (@capacitor/geolocation)
async function startNetworkAssist() {
  const G = cap('Geolocation');
  if (G) {
    // Immediate Wi-Fi / cell fix so indoor tracking starts right away without waiting for GPS satellites
    G.getCurrentPosition({ enableHighAccuracy: false, maximumAge: 15000, timeout: 8000 })
      .then(pos => { if (gpsOn && pos) handlePos(pos, null, true); })
      .catch(() => {});
    // Keep a foreground fused watcher alive (GPS + Wi-Fi + mobile data)
    try {
      gpsNetWatch = await G.watchPosition(
        { enableHighAccuracy: false, maximumAge: 5000, timeout: 15000 },
        (pos, err) => { if (gpsOn && pos) handlePos(pos, err, true); }
      );
    } catch (e) { gpsNetWatch = null; }
  } else if (navigator.geolocation && gpsBg) {
    navigator.geolocation.getCurrentPosition(
      pos => { if (gpsOn) handlePos(pos, null, true); },
      () => {},
      { enableHighAccuracy: false, maximumAge: 15000, timeout: 8000 }
    );
  }
}

function stopNetworkAssist() {
  const G = cap('Geolocation');
  if (gpsNetWatch != null) {
    try {
      if (G && G.clearWatch) G.clearWatch({ id: gpsNetWatch });
      else if (G && G.stopWatch) G.stopWatch({ coordsId: gpsNetWatch });
    } catch (e) {}
    gpsNetWatch = null;
  }
}

async function gpsBegin() {
  if (gpsOn) return;
  gpsOn = true;
  View.gps = true; saveView();
  resetKalman();
  paintGpsInfo();
  const P = window.Capacitor && window.Capacitor.Plugins;
  try {
    if (P && P.BackgroundGeolocation) {
      // native foreground-service tracking: GPS + automatic Wi-Fi/cell NETWORK_PROVIDER fallback
      gpsBg = true;
      await P.BackgroundGeolocation.start(
        {
          backgroundMessage: 'Recording your path (GPS + Wi-Fi/Data) - tap to open XTactics',
          backgroundTitle: 'XTactics GPS tracking',
          requestPermissions: true,
          stale: false,
          distanceFilter: 2,
          minIntervalMs: 1000,
          networkFallback: true,
          locationLog: true
        },
        (loc, err) => handlePos(loc, err, false)
      );
      // Also grab an immediate Wi-Fi / data fix via FusedLocationProvider while satellites lock
      startNetworkAssist();
      if (!drainTimer) drainTimer = setInterval(() => { if (gpsBg) drainLocationLog(); }, 10000);
      drainLocationLog();
    } else if (P && P.Geolocation) {
      gpsBg = false;
      try { if (P.Geolocation.requestPermissions) await P.Geolocation.requestPermissions(); } catch (e) {}
      gpsWatch = await P.Geolocation.watchPosition(
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000, distanceFilter: 0 },
        (pos, e) => handlePos(pos, e, false)
      );
      startNetworkAssist();
    } else if (navigator.geolocation) {
      gpsBg = false;
      gpsWatch = navigator.geolocation.watchPosition(
        pos => handlePos(pos, null, false),
        e => {
          // If high-accuracy fails (e.g. desktop / Wi-Fi only), fall back to coarse network location
          navigator.geolocation.getCurrentPosition(
            pos => handlePos(pos, null, true),
            () => gpsFail(e),
            { enableHighAccuracy: false, maximumAge: 15000, timeout: 10000 }
          );
        },
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    } else {
      gpsOn = false;
      window.alert('This device has no GPS/location support.');
      paintGpsInfo();
      return;
    }
    const now = Date.now();
    gpsTrack = newTrack(now, []);
    tracks.push(gpsTrack);
    if (!staleTimer) staleTimer = setInterval(() => {
      renderLastGpsMarker();
      if (gpsOn || lastGpsFix) paintGpsInfo();
    }, 5000);
    toast(gpsBg ? 'GPS + Wi-Fi/Data tracking on (works with screen off)' : 'GPS + Wi-Fi/Data tracking on');
  } catch (e) {
    gpsOn = false;
    gpsBg = false;
    View.gps = false; saveView();
    gpsFail(e);
    paintGpsInfo();
  }
}

function gpsStop() {
  const P = window.Capacitor && window.Capacitor.Plugins;
  stopNetworkAssist();
  if (gpsBg && P && P.BackgroundGeolocation) {
    try { P.BackgroundGeolocation.stop(); } catch (e) {}
    gpsBg = false;
  } else if (gpsWatch != null) {
    try {
      if (P && P.Geolocation && P.Geolocation.clearWatch) P.Geolocation.clearWatch({ id: gpsWatch });
      else if (P && P.Geolocation && P.Geolocation.stopWatch) P.Geolocation.stopWatch({ coordsId: gpsWatch });
      else navigator.geolocation.clearWatch(gpsWatch);
    } catch (e) {}
  }
  gpsWatch = null;
  gpsOn = false;
  View.gps = false; saveView();
  if (gpsTrack) {
    gpsTrack.end = Date.now();
    if (gpsTrack.pts.length < 2) tracks = tracks.filter(t => t !== gpsTrack);
    gpsTrack = null;
  }
  resetKalman();
  saveLastGps(true);
  saveTracks();
  if (gpsMarker) { gpsMarker.remove(); gpsMarker = null; }
  if (gpsAcc) { gpsAcc.remove(); gpsAcc = null; }
  gpsPinged = false;
  elevBase = null;
  drawTracks();
  renderLastGpsMarker();
  paintGpsInfo();
}

function initGps() {
  loadLastGps();
  renderLastGpsMarker();
  if (lastGpsFix) {
    if (typeof lastGpsFix.alt === 'number' && isFinite(lastGpsFix.alt) && lastGpsFix.alt !== 0) {
      liveElev = { m: lastGpsFix.alt, ft: lastGpsFix.alt * 3.28084, src: 'gps', lat: lastGpsFix.lat, lng: lastGpsFix.lng, t: lastGpsFix.t };
    } else {
      updateTerrainElevation(lastGpsFix.lat, lastGpsFix.lng);
    }
  }
  paintElevHud();
  const eh = $('elev-hud');
  if (eh) eh.addEventListener('click', async () => {
    toast('Updating real-time elevation...');
    const fix = await locateOnce(true);
    if (fix) {
      lastSeen = fix;
      await updateTerrainElevation(fix.lat, fix.lng);
      paintElevHud();
      paintGpsInfo();
    }
  });
  document.getElementById('gps-center').addEventListener('click', () => {
    const tgt = lastSeen || lastGpsFix;
    if (tgt) map.setView([tgt.lat, tgt.lng], Math.max(map.getZoom(), 16));
    else toast('No GPS fix yet');
  });
  document.getElementById('gps-clear').addEventListener('click', () => {
    const mine = tracks.filter(t => !t.src);
    if (!mine.length) return;
    if (!window.confirm('Delete ALL your recorded track lines (' + mine.length + ' segment(s))?')) return;
    tracks.filter(t => isMine(t) && (t.shared || Settings.gdGroup)).forEach(t => rememberDeleted(t.uid));
    tracks = tracks.filter(t => t.src);   // friends' tracks stay (remove them in Layers)
    if (gpsOn) {
      resetKalman();
      gpsTrack = newTrack(Date.now(), lastSeen ? [lastSeen] : []);
      tracks.push(gpsTrack);
    } else gpsTrack = null;
    saveTracks();
    drawTracks();
    paintGpsInfo();
  });
  // pull background-logged points in as soon as the app wakes up
  document.addEventListener('visibilitychange', () => { if (!document.hidden && gpsBg) drainLocationLog(); });
  window.addEventListener('resume', () => { if (gpsBg) drainLocationLog(); });
  $('gps-btn').addEventListener('click', () => {
    if (gpsOn) { gpsStop(); toast('GPS tracking off - track saved'); return; }
    if (isDrawing()) { toast('Finish drawing first (Done / Cancel)'); return; }
    gpsBegin();
  });
  if (!staleTimer) staleTimer = setInterval(() => {
    renderLastGpsMarker();
    if (gpsOn || lastGpsFix) paintGpsInfo();
  }, 5000);
  // GPS was on when the app closed -> resume recording
  if (View.gps) gpsBegin();
}

/** One-shot position (GPS with automatic Wi-Fi / mobile-data fallback). */
async function locateOnce(silent) {
  if (lastSeen && Date.now() - lastSeen.t < 45000) return lastSeen;
  const G = cap('Geolocation');
  const norm = (p, src) => ({
    lat: p.coords.latitude,
    lng: p.coords.longitude,
    acc: p.coords.accuracy || null,
    alt: (typeof p.coords.altitude === 'number' && isFinite(p.coords.altitude)) ? p.coords.altitude : null,
    t: p.timestamp || Date.now(),
    src: src || ((p.coords.accuracy && p.coords.accuracy > 35) ? 'net' : 'gps')
  });
  try {
    if (G) {
      try { if (G.requestPermissions) await G.requestPermissions(); } catch (e) {}
      try {
        const p = await G.getCurrentPosition({ enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 });
        const fix = norm(p);
        lastSeen = fix;
        lastGpsFix = fix; saveLastGps(true); renderLastGpsMarker();
        if (fix.alt == null || fix.alt === 0) updateTerrainElevation(fix.lat, fix.lng); else { liveElev = { m: fix.alt, ft: fix.alt * 3.28084, src: 'gps', lat: fix.lat, lng: fix.lng, t: fix.t }; paintElevHud(); }
        return fix;
      } catch (e1) {
        // Fall back to Wi-Fi / mobile data location
        const p = await G.getCurrentPosition({ enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 });
        const fix = norm(p, 'net');
        lastSeen = fix;
        lastGpsFix = fix; saveLastGps(true); renderLastGpsMarker();
        updateTerrainElevation(fix.lat, fix.lng);
        return fix;
      }
    }
    if (navigator.geolocation) {
      const getPos = opts => new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, opts));
      try {
        const p = await getPos({ enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 });
        const fix = norm(p);
        lastSeen = fix;
        lastGpsFix = fix; saveLastGps(true); renderLastGpsMarker();
        if (fix.alt == null || fix.alt === 0) updateTerrainElevation(fix.lat, fix.lng); else { liveElev = { m: fix.alt, ft: fix.alt * 3.28084, src: 'gps', lat: fix.lat, lng: fix.lng, t: fix.t }; paintElevHud(); }
        return fix;
      } catch (e1) {
        const p = await getPos({ enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 });
        const fix = norm(p, 'net');
        lastSeen = fix;
        lastGpsFix = fix; saveLastGps(true); renderLastGpsMarker();
        updateTerrainElevation(fix.lat, fix.lng);
        return fix;
      }
    }
  } catch (e) {
    if (lastGpsFix && Date.now() - lastGpsFix.t < 300000) return lastGpsFix;
    if (!silent) toast('Could not get your location: ' + (e && e.message ? e.message : e));
    return null;
  }
  if (!silent) toast('This device has no location support');
  return null;
}
