// XTactics - COMPASS: native Android sensor-fused hardware compass (+ tilt-compensated
// web fallback), smooth 60fps dial, integer NATO mils ring, live grid + real-time elevation,
// and target navigation to any Friend (live-tracked), Pin, Map tap, or Coordinates.
'use strict';

const TARGET_KEY = 'xt.compass.target.v1';

const Compass = {
  rawHeading: null,       // latest sensor azimuth (degrees true or magnetic, 0-360)
  heading: null,          // circularly smoothed heading for needle/dial
  trueNorth: false,       // true when magnetic declination was applied natively
  accuracy: 3,            // Android sensor accuracy 0..3 (low < 2 shows calibration tip)
  hasAbsolute: false,     // prevents relative gyro events from overwriting absolute compass
  locked: false,          // dial frozen at current heading
  frozenHeading: null,
  pickMode: false,        // next map tap sets the target instead of a pin
  target: null,           // {lat, lng, name, uid?} (uid links to live friend/pin so it follows updates)
  marker: null,
  line: null,
  layer: null,
  sensorOn: false,
  nativeHandle: null,
  locWatch: null,
  _raf: null,
  _tick: null,
  _absHandler: null,
  _relHandler: null
};
window.Compass = Compass;   // map.js checks Compass.pickMode from its tap handler

function saveTarget() {
  Store.set(TARGET_KEY, Compass.target || null);
}
function loadTarget() {
  const t = Store.get(TARGET_KEY, null) || Store.get('***', null);
  if (t && typeof t.lat === 'number' && typeof t.lng === 'number') Compass.target = t;
}

/** Resolve target coordinates live if linked to a friend's live location or moved pin. */
function resolvedTarget() {
  if (!Compass.target) return null;
  if (Compass.target.uid && typeof findPinByUid === 'function') {
    const livePin = findPinByUid(Compass.target.uid);
    if (livePin && typeof livePin.lat === 'number' && typeof livePin.lng === 'number') {
      Compass.target.lat = livePin.lat;
      Compass.target.lng = livePin.lng;
      if (livePin.isLoc) Compass.target.name = livePin.owner || livePin.name;
    }
  }
  return Compass.target;
}

/** Circular shortest-angle difference (a -> b) in (-180, +180]. */
function angleDiff(a, b) {
  let d = ((b - a) % 360 + 540) % 360 - 180;
  return d === -180 ? 180 : d;
}

function feedHeading(deg, isTrue, accuracy) {
  if (typeof deg !== 'number' || !isFinite(deg)) return;
  const norm = ((deg % 360) + 360) % 360;
  Compass.rawHeading = norm;
  if (isTrue != null) Compass.trueNorth = !!isTrue;
  if (typeof accuracy === 'number') Compass.accuracy = accuracy;
  if (Compass.heading == null) Compass.heading = norm;
}

// ---------------------------------------------------------------- tilt-compensated web fallback
function screenAngle() {
  if (window.screen && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
  if (typeof window.orientation === 'number') return window.orientation;
  return 0;
}

/** 3D Euler Z-X'-Y'' tilt-compensated compass heading from DeviceOrientationEvent. */
function webTiltHeading(e) {
  if (typeof e.webkitCompassHeading === 'number' && isFinite(e.webkitCompassHeading)) {
    return (e.webkitCompassHeading + screenAngle() + 360) % 360;
  }
  if (typeof e.alpha !== 'number' || !isFinite(e.alpha)) return null;
  const beta = typeof e.beta === 'number' && isFinite(e.beta) ? e.beta : 0;
  const gamma = typeof e.gamma === 'number' && isFinite(e.gamma) ? e.gamma : 0;

  // Flat-phone fast path vs tilted 3D projection
  if (Math.abs(beta) < 15 && Math.abs(gamma) < 15) {
    return ((360 - e.alpha) + screenAngle() + 360) % 360;
  }
  const rad = Math.PI / 180;
  const a = e.alpha * rad, b = beta * rad, g = gamma * rad;
  const cA = Math.cos(a), sA = Math.sin(a);
  const cB = Math.cos(b), sB = Math.sin(b);
  const cG = Math.cos(g), sG = Math.sin(g);

  // Project device -Z (back camera direction when tilted upright) onto East/North horizontal plane
  const rA = -cA * sG - sA * sB * cG;
  const rB = -sA * sG + cA * sB * cG;
  let heading = Math.atan2(rA, rB) * (180 / Math.PI);
  if (isNaN(heading)) return ((360 - e.alpha) + screenAngle() + 360) % 360;
  heading = (heading + screenAngle() + 360) % 360;
  return heading;
}

// ---------------------------------------------------------------- sensor start / stop
async function cmpSensorStart() {
  if (Compass.sensorOn) return;
  Compass.sensorOn = true;
  Compass.hasAbsolute = false;

  // 1. Prefer native Android CompassSensorPlugin (TYPE_ROTATION_VECTOR + True North declination)
  const CS = cap('CompassSensor');
  if (CS && CS.start) {
    try {
      const loc = typeof getBestLocation === 'function' ? getBestLocation() : (lastSeen || null);
      const opts = loc ? { lat: loc.lat, lng: loc.lng, alt: loc.alt || 0 } : {};
      Compass.nativeHandle = await CS.addListener('heading', data => {
        if (!Compass.sensorOn || !data) return;
        feedHeading(data.heading, data.trueNorth, data.accuracy);
      });
      await CS.start(opts);
      return;
    } catch (e) {
      // Fall through to web orientation API if native plugin unavailable
      if (Compass.nativeHandle && Compass.nativeHandle.remove) { try { Compass.nativeHandle.remove(); } catch (e2) {} }
      Compass.nativeHandle = null;
    }
  }

  // 2. Web / browser fallback: strictly prefer deviceorientationabsolute over relative gyro!
  Compass._absHandler = e => {
    if (!Compass.sensorOn) return;
    if (e.absolute === true || typeof e.webkitCompassHeading === 'number') {
      Compass.hasAbsolute = true;
      const h = webTiltHeading(e);
      if (h != null) feedHeading(h, false, 3);
    }
  };
  Compass._relHandler = e => {
    if (!Compass.sensorOn) return;
    if (Compass.hasAbsolute) return; // NEVER let relative gyro overwrite absolute magnetic compass!
    if (e.absolute === true || typeof e.webkitCompassHeading === 'number') {
      Compass.hasAbsolute = true;
      const h = webTiltHeading(e);
      if (h != null) feedHeading(h, false, 3);
    }
  };
  window.addEventListener('deviceorientationabsolute', Compass._absHandler, true);
  window.addEventListener('deviceorientation', Compass._relHandler, true);
}

/** iOS 13+ Safari requires requestPermission() to run synchronously inside a user tap handler. */
function requestIosCompassPermission() {
  const D = window.DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function' && !Compass._iosPermAsked) {
    Compass._iosPermAsked = true;
    D.requestPermission().then(r => {
      if (r !== 'granted') {
        Compass._iosPermAsked = false;
        toast('Allow Motion & Orientation access in Safari so the compass can rotate', 4500);
      }
    }).catch(() => { Compass._iosPermAsked = false; });
  }
}

function cmpSensorStop() {
  if (!Compass.sensorOn) return;
  Compass.sensorOn = false;
  const CS = cap('CompassSensor');
  if (CS && CS.stop) { try { CS.stop(); } catch (e) {} }
  if (Compass.nativeHandle && Compass.nativeHandle.remove) { try { Compass.nativeHandle.remove(); } catch (e) {} }
  Compass.nativeHandle = null;
  if (Compass._absHandler) window.removeEventListener('deviceorientationabsolute', Compass._absHandler, true);
  if (Compass._relHandler) window.removeEventListener('deviceorientation', Compass._relHandler, true);
}

/** Acquire a live fix while Compass is open even when GPS track recording is OFF. */
async function cmpLocStart() {
  if (gpsOn) return; // main GPS tracker is already running
  const loc = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
  if (loc && typeof updateTerrainElevation === 'function' && (loc.alt == null || loc.alt === 0)) {
    updateTerrainElevation(loc.lat, loc.lng);
  }
  const G = cap('Geolocation');
  if (G && G.watchPosition) {
    try {
      if (G.requestPermissions) await G.requestPermissions();
      Compass.locWatch = await G.watchPosition(
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 },
        (pos) => {
          if (!pos || !pos.coords) return;
          const fix = {
            lat: pos.coords.latitude, lng: pos.coords.longitude,
            acc: pos.coords.accuracy || null,
            alt: (typeof pos.coords.altitude === 'number' && isFinite(pos.coords.altitude)) ? pos.coords.altitude : null,
            speedMs: (typeof pos.coords.speed === 'number' && isFinite(pos.coords.speed) && pos.coords.speed >= 0) ? pos.coords.speed : null,
            t: pos.timestamp || Date.now(),
            src: (pos.coords.accuracy && pos.coords.accuracy > 35) ? 'net' : 'gps'
          };
          lastSeen = fix;
          lastGpsFix = fix;
          saveLastGps(false);
          if (fix.alt != null && fix.alt !== 0) {
            liveElev = { m: fix.alt, ft: fix.alt * 3.28084, src: 'gps', lat: fix.lat, lng: fix.lng, t: fix.t };
            paintElevHud();
          } else {
            updateTerrainElevation(fix.lat, fix.lng);
          }
          const CS = cap('CompassSensor');
          if (CS && CS.setLocation) CS.setLocation({ lat: fix.lat, lng: fix.lng, alt: fix.alt || 0 }).catch(() => {});
          cmpPaintCards();
        }
      );
      return;
    } catch (e) {}
  }
  // Fallback one-shot fix (works over Wi-Fi / Data too!)
  if (typeof locateOnce === 'function') {
    const fix = await locateOnce(true);
    if (fix) {
      lastSeen = fix;
      const CS = cap('CompassSensor');
      if (CS && CS.setLocation) CS.setLocation({ lat: fix.lat, lng: fix.lng, alt: fix.alt || 0 }).catch(() => {});
      cmpPaintCards();
    }
  }
}

function cmpLocStop() {
  if (Compass.locWatch != null) {
    const G = cap('Geolocation');
    try {
      if (G && G.clearWatch) G.clearWatch({ id: Compass.locWatch });
      else if (G && G.stopWatch) G.stopWatch({ coordsId: Compass.locWatch });
    } catch (e) {}
    Compass.locWatch = null;
  }
}

// ---------------------------------------------------------------- smooth 60fps dial drawing
function drawCompassDial() {
  const cv = $('cmp-dial');
  if (!cv) return;
  const dpr = window.devicePixelRatio || 1;
  const size = cv.clientWidth || 300;
  if (cv.width !== Math.round(size * dpr)) { cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, size, size);
  const cx = size / 2, cy = size / 2, R = size / 2 - 8;

  // Smoothly interpolate displayed heading toward raw sensor heading
  if (!Compass.locked && Compass.rawHeading != null) {
    if (Compass.heading == null) Compass.heading = Compass.rawHeading;
    else {
      const d = angleDiff(Compass.heading, Compass.rawHeading);
      Compass.heading = (Compass.heading + d * 0.22 + 360) % 360;
    }
  }
  const hd = Compass.locked ? Compass.frozenHeading : Compass.heading;
  const rot = (hd == null ? 0 : -hd) * Math.PI / 180;

  // Outer bezel + body
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#0d1117'; g.fill();
  g.lineWidth = 2.5; g.strokeStyle = 'rgba(143,209,79,0.4)'; g.stroke();
  g.beginPath(); g.arc(cx, cy, R - 10, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1; g.stroke();

  // Fixed lubber triangle at 12 o'clock (shows where top of phone points)
  g.beginPath();
  g.moveTo(cx, cy - R - 4);
  g.lineTo(cx - 6, cy - R + 7);
  g.lineTo(cx + 6, cy - R + 7);
  g.closePath();
  g.fillStyle = '#8fd14f';
  g.fill();

  g.save(); g.translate(cx, cy); g.rotate(rot);

  // Degree ticks (every 2 deg)
  for (let d = 0; d < 360; d += 2) {
    const major = d % 10 === 0, mid = d % 5 === 0;
    const a = (d - 90) * Math.PI / 180;
    const r1 = R - 14, r2 = R - (major ? 26 : mid ? 21 : 18);
    g.beginPath();
    g.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    g.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    g.strokeStyle = major ? '#e6edf3' : 'rgba(230,237,243,0.42)';
    g.lineWidth = major ? 1.6 : 1;
    g.stroke();
  }

  // Degree numbers (30 deg steps)
  g.font = '600 ' + Math.round(R * 0.082) + 'px ui-monospace, monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = 0; d < 360; d += 30) {
    const a = (d - 90) * Math.PI / 180, rr = R - 38;
    g.save(); g.translate(Math.cos(a) * rr, Math.sin(a) * rr); g.rotate(a + Math.PI / 2);
    g.fillStyle = '#e6edf3';
    g.fillText(String(d === 0 ? 360 : d), 0, 0);
    g.restore();
  }

  // NATO mils outer ring — CLEAN WHOLE INTEGERS (hundreds/tens of mils, e.g. 000, 053, 107, 160...)
  g.font = '600 ' + Math.round(R * 0.066) + 'px ui-monospace, monospace';
  for (let d = 0; d < 360; d += 30) {
    const a = (d - 90) * Math.PI / 180, rr = R - 5;
    const milLabel = String(Math.round(GRID.toMils(d) / 10) % 640).padStart(3, '0');
    g.save(); g.translate(Math.cos(a) * rr, Math.sin(a) * rr); g.rotate(a + Math.PI / 2);
    g.fillStyle = '#ef5350';
    g.fillText(milLabel, 0, 0);
    g.restore();
  }

  // Cardinal letters (always upright relative to viewer!)
  g.font = '800 ' + Math.round(R * 0.125) + 'px system-ui';
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([c, d]) => {
    const a = (d - 90) * Math.PI / 180, rr = R - 58;
    g.fillStyle = c === 'N' ? '#ef5350' : '#9fb3c8';
    g.save(); g.translate(Math.cos(a) * rr, Math.sin(a) * rr); g.rotate(-rot);
    g.fillText(c, 0, 0); g.restore();
  });

  // North-pointing magnetic needle (rotates with the rose so red tip ALWAYS points North)
  g.beginPath(); g.moveTo(0, -(R - 72)); g.lineTo(-5, 0); g.lineTo(0, 8); g.lineTo(5, 0); g.closePath();
  g.fillStyle = 'rgba(239, 83, 80, 0.85)'; g.fill();
  g.beginPath(); g.moveTo(0, R - 76); g.lineTo(-4.5, 0); g.lineTo(0, -6); g.lineTo(4.5, 0); g.closePath();
  g.fillStyle = 'rgba(180, 195, 210, 0.55)'; g.fill();

  // Target bearing pointer (bright gold/green arrow pointing straight to Pin / Friend / Coords!)
  const me = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
  const tgt = resolvedTarget();
  if (tgt && me) {
    const brg = GRID.bearing(me, tgt);
    const bRad = brg * Math.PI / 180;
    g.save();
    g.rotate(bRad);
    // Bold glowing pointer shaft from center toward target on outer bezel
    g.beginPath();
    g.moveTo(0, -(R - 18));
    g.lineTo(-8, -(R - 34));
    g.lineTo(-3, -(R - 32));
    g.lineTo(-3, -18);
    g.lineTo(3, -18);
    g.lineTo(3, -(R - 32));
    g.lineTo(8, -(R - 34));
    g.closePath();
    g.fillStyle = '#facc15';
    g.strokeStyle = '#0b1118';
    g.lineWidth = 1.5;
    g.fill();
    g.stroke();
    g.restore();
  }
  g.restore();

  // Center hub ring
  g.beginPath(); g.arc(cx, cy, 8, 0, Math.PI * 2); g.fillStyle = '#1e293b'; g.fill();
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.25)'; g.stroke();
}

function cmpAnimLoop() {
  const m = $('compass-modal');
  if (!m || m.classList.contains('hidden')) { Compass._raf = null; return; }
  drawCompassDial();
  Compass._raf = requestAnimationFrame(cmpAnimLoop);
}

// ---------------------------------------------------------------- cards & steering guidance
function cmpSpeedMi(h) {
  if (!h) return null;
  if (typeof h.speedMs === 'number' && h.speedMs > 0.2) return h.speedMs * 2.23694;
  if (gpsTrack && gpsTrack.pts.length >= 2) {
    const a = gpsTrack.pts[gpsTrack.pts.length - 2], b = gpsTrack.pts[gpsTrack.pts.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (dt > 0 && dt < 60) { const v = haversineMi(a, b) / (dt / 3600); if (v > 0.15) return v; }
  }
  return null;
}

function tzAbbr() {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const m = /\b([A-Z]{3,4})\b/.exec(z.replace(/\//g, ' '));
    if (m) return m[1];
    const d = new Date();
    const off = -d.getTimezoneOffset() / 60;
    return 'UTC' + (off >= 0 ? '+' : '') + off;
  } catch (e) { return ''; }
}

function cmpPaintCards() {
  const me = typeof getBestLocation === 'function' ? getBestLocation() : (lastSeen || null);
  const tgt = resolvedTarget();
  const hd = Compass.locked ? Compass.frozenHeading : Compass.heading;

  const gridEl = $('cmp-grid');
  if (gridEl) {
    if (me) {
      const m = GRID.mgrsFromLatLon(me.lat, me.lng, 4);
      gridEl.textContent = m || fmtCoord(me.lat, me.lng);
    } else gridEl.textContent = 'Acquiring GPS\u2026';
  }

  const alt = $('cmp-alt');
  if (alt) {
    const ev = typeof getBestElevation === 'function' ? getBestElevation() : null;
    alt.textContent = ev ? (Math.round(ev.ft).toLocaleString() + ' ft ' + ev.src) : '\u2014';
  }

  const spd = $('cmp-spd');
  if (spd) { const v = cmpSpeedMi(me); spd.textContent = v != null ? v.toFixed(1) + ' MPH' : '0 MPH'; }

  const tm = $('cmp-time');
  if (tm) {
    const d = new Date();
    tm.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' ' + tzAbbr();
  }

  const dist = $('cmp-dist'), eta = $('cmp-eta'), brgEl = $('cmp-brg'), steerEl = $('cmp-steer');
  if (tgt && me) {
    const mi = haversineMi(me, tgt);
    const brg = Math.round(GRID.bearing(me, tgt)) % 360;
    if (dist) dist.textContent = fmtDist(mi);
    if (brgEl) brgEl.textContent = String(brg).padStart(3, '0') + '\u00b0 / ' + String(GRID.toMils(brg)).padStart(4, '0');
    if (eta) {
      const v = cmpSpeedMi(me);
      if (mi * 1609.34 < 20) eta.textContent = 'ARRIVED';
      else if (v != null && v > 0.3) {
        const mins = Math.round((mi / v) * 60);
        eta.textContent = mins >= 60 ? Math.floor(mins / 60) + 'h ' + String(mins % 60).padStart(2, '0') + 'm' : mins + 'm';
      } else {
        // Estimate walking ETA at 3 MPH when standing still
        const walkMins = Math.max(1, Math.round((mi / 3) * 60));
        eta.textContent = '~' + (walkMins >= 60 ? Math.floor(walkMins / 60) + 'h ' + String(walkMins % 60).padStart(2, '0') + 'm' : walkMins + 'm') + ' walk';
      }
    }
    if (steerEl) {
      if (mi * 1609.34 < 20) {
        steerEl.textContent = '\u2713 ARRIVED AT ' + (tgt.name || 'TARGET').toUpperCase();
        steerEl.className = 'cmp-steer on-course';
      } else if (hd != null) {
        const diff = Math.round(angleDiff(hd, brg));
        if (Math.abs(diff) <= 8) {
          steerEl.textContent = '\u25b2 ON HEADING \u00b7 ' + fmtDist(mi) + ' to ' + (tgt.name || 'Target');
          steerEl.className = 'cmp-steer on-course';
        } else if (diff > 0) {
          steerEl.textContent = '\u21b7 TURN RIGHT ' + diff + '\u00b0 \u00b7 ' + fmtDist(mi) + ' to ' + (tgt.name || 'Target');
          steerEl.className = 'cmp-steer';
        } else {
          steerEl.textContent = '\u21b6 TURN LEFT ' + Math.abs(diff) + '\u00b0 \u00b7 ' + fmtDist(mi) + ' to ' + (tgt.name || 'Target');
          steerEl.className = 'cmp-steer';
        }
      } else {
        steerEl.textContent = 'Target: ' + (tgt.name || 'Target') + ' \u00b7 BRG ' + String(brg).padStart(3, '0') + '\u00b0 \u00b7 ' + fmtDist(mi);
        steerEl.className = 'cmp-steer';
      }
      steerEl.classList.remove('hidden');
    }
  } else {
    if (dist) dist.textContent = '\u2014';
    if (eta) eta.textContent = '\u2014';
    if (brgEl) brgEl.textContent = '\u2014';
    if (steerEl) steerEl.classList.add('hidden');
  }

  const head = $('cmp-head');
  if (head) {
    const prefix = Compass.trueNorth ? 'T ' : 'M ';
    if (hd == null || !isFinite(hd)) head.textContent = prefix + '\u2014';
    else {
      const dd = ((Math.round(hd) % 360) + 360) % 360;
      const showD = dd === 360 ? 0 : dd;
      head.textContent = prefix + String(showD).padStart(3, '0') + '\u00b0 / ' + String(GRID.toMils(showD)).padStart(4, '0') + ' MILS';
    }
  }

  const cal = $('cmp-cal');
  if (cal) {
    const lowAcc = Compass.sensorOn && Compass.accuracy < 2;
    cal.classList.toggle('hidden', !lowAcc);
  }

  const tn = $('cmp-target-name');
  if (tn) tn.textContent = tgt ? ('Target: ' + (tgt.name || 'TARGET')) : 'No target set';
  const ct = $('cmp-clear-target');
  if (ct) ct.classList.toggle('hidden', !tgt);
}

// ---------------------------------------------------------------- target marker & pickers (Friend / Pin / Map / Coords)
function paintTargetMarker() {
  if (Compass.marker) { map.removeLayer(Compass.marker); Compass.marker = null; }
  if (Compass.line) { map.removeLayer(Compass.line); Compass.line = null; }
  if (!Compass.layer) Compass.layer = L.layerGroup().addTo(map);
  const t = resolvedTarget();
  if (!t) return;
  Compass.marker = L.marker([t.lat, t.lng], {
    interactive: false, keyboard: false, zIndexOffset: 1300,
    icon: L.divIcon({ className: 'tk-target-wrap', html: '<span class="tk-target"></span>', iconSize: [26, 26], iconAnchor: [13, 13] })
  }).addTo(Compass.layer);
  const me = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
  if (me) {
    Compass.line = L.polyline([[me.lat, me.lng], [t.lat, t.lng]],
      { color: '#facc15', weight: 2.5, opacity: 0.85, dashArray: '6 8', interactive: false }).addTo(Compass.layer);
  }
}

Compass.setTarget = function (lat, lng, name, uidRef) {
  Compass.target = { lat, lng, name: name || 'Target', uid: uidRef || '' };
  saveTarget();
  Compass.exitPick();
  hideCompassPicker();
  paintTargetMarker();
  cmpPaintCards();
  toast('Compass locked on ' + (name || 'Target'));
};
Compass.clearTarget = function () {
  Compass.target = null;
  saveTarget();
  Compass.exitPick();
  hideCompassPicker();
  paintTargetMarker();
  cmpPaintCards();
};
Compass.exitPick = function () {
  if (!Compass.pickMode) return;
  Compass.pickMode = false;
  map.getContainer().style.cursor = '';
};

function hideCompassPicker() {
  const box = $('cmp-pick-list');
  if (box) { box.textContent = ''; box.classList.add('hidden'); }
}

function showFriendPicker() {
  const box = $('cmp-pick-list');
  if (!box) return;
  box.textContent = '';
  box.classList.remove('hidden');
  const me = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
  // Collect friends' shared live location pins (from Google Drive group or shared links)
  const friends = pins.filter(p => p.isLoc && p.src);
  box.appendChild(el('div', 'am-sub', 'Find a friend sharing GPS'));
  if (!friends.length) {
    box.appendChild(el('div', 'am-empty', 'No friends are sharing their GPS location yet. Open Menu \u2192 Group & Google sync and tap Download map data to fetch friends\u2019 locations.'));
    if (Settings.mode === 'google' && Settings.gdGroup) {
      const btn = el('button', 'xt-mini', 'Download friends now');
      btn.addEventListener('click', async () => {
        await Sync.download(false);
        showFriendPicker();
      });
      box.appendChild(btn);
    }
    return;
  }
  friends.sort((a, b) => (b.ts || 0) - (a.ts || 0)).forEach(p => {
    const row = el('button', 'cmp-pick-row');
    const distTxt = me ? fmtDist(haversineMi(me, p)) : '';
    const agoTxt = p.ts && typeof fmtAgo === 'function' ? fmtAgo(p.ts) : '';
    row.append(
      el('span', 'nm', (p.owner || p.name)),
      el('span', 'ct', [distTxt, agoTxt].filter(Boolean).join(' \u00b7 '))
    );
    row.addEventListener('click', () => Compass.setTarget(p.lat, p.lng, p.owner || p.name, p.uid));
    box.appendChild(row);
  });
}

function showPinPicker() {
  const box = $('cmp-pick-list');
  if (!box) return;
  box.textContent = '';
  box.classList.remove('hidden');
  const me = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
  const list = pins.filter(p => !p.isLoc && itemVisible(p));
  box.appendChild(el('div', 'am-sub', 'Navigate to a pin'));
  if (!list.length) {
    box.appendChild(el('div', 'am-empty', 'No pins on the map yet. Tap the map to drop a pin or download from your group.'));
    return;
  }
  if (me) list.sort((a, b) => haversineMi(me, a) - haversineMi(me, b));
  list.slice(0, 20).forEach(p => {
    const row = el('button', 'cmp-pick-row');
    const distTxt = me ? fmtDist(haversineMi(me, p)) : fmtCoord(p.lat, p.lng);
    row.append(
      el('span', 'nm', (p.icon ? p.icon + ' ' : '') + (p.ev ? p.ev.title : p.name)),
      el('span', 'ct', distTxt + (p.src ? ' \u00b7 ' + p.owner : ''))
    );
    row.addEventListener('click', () => Compass.setTarget(p.lat, p.lng, p.ev ? p.ev.title : p.name, p.uid));
    box.appendChild(row);
  });
}

// ---------------------------------------------------------------- open / close
function openCompass() {
  hideCompassPicker();
  openModal('compass-modal');
  cmpSensorStart();
  cmpLocStart();
  paintTargetMarker();
  cmpPaintCards();
  if (!Compass._raf) Compass._raf = requestAnimationFrame(cmpAnimLoop);
  if (!Compass._tick) Compass._tick = setInterval(() => {
    const m = $('compass-modal');
    if (m && !m.classList.contains('hidden')) cmpPaintCards();
    const tgt = resolvedTarget();
    const me = typeof getBestLocation === 'function' ? getBestLocation() : lastSeen;
    if (tgt && Compass.line && me) Compass.line.setLatLngs([[me.lat, me.lng], [tgt.lat, tgt.lng]]);
  }, 500);
}

function initCompass() {
  loadTarget();
  paintTargetMarker();
  $('compass-btn').addEventListener('click', () => {
    requestIosCompassPermission();
    openCompass();
  });
  $('cmp-lock').addEventListener('click', () => {
    Compass.locked = !Compass.locked;
    Compass.frozenHeading = Compass.locked ? Compass.heading : null;
    $('cmp-lock').classList.toggle('on', Compass.locked);
    $('cmp-lock').innerHTML = Compass.locked ? '&#128274;' : '&#128275;';
    drawCompassDial();
  });
  $('cmp-find-friend').addEventListener('click', showFriendPicker);
  $('cmp-find-pin').addEventListener('click', showPinPicker);
  $('cmp-set-target').addEventListener('click', () => {
    Compass.pickMode = true;
    closeModal('compass-modal');
    map.getContainer().style.cursor = 'crosshair';
    toast('Tap the map to set the compass target');
  });
  $('cmp-coords-btn').addEventListener('click', () => {
    closeModal('compass-modal');
    $('grid-btn').click();
  });
  $('cmp-clear-target').addEventListener('click', () => Compass.clearTarget());

  const mo = new MutationObserver(() => {
    const m = $('compass-modal');
    if (m && m.classList.contains('hidden')) {
      cmpSensorStop();
      cmpLocStop();
      if (Compass._raf) { cancelAnimationFrame(Compass._raf); Compass._raf = null; }
      hideCompassPicker();
    }
  });
  mo.observe($('compass-modal'), { attributes: true, attributeFilter: ['class'] });
}
