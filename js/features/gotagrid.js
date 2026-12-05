// XTactics - GO TO GRID menu: enter coordinates as decimal degrees, MGRS, UTM or
// degrees/minutes/seconds, preview them, then GO (fly the map there + set a target
// marker) or NAVIGATE (open the compass pointed at them).
'use strict';

const GoToGrid = { mode: 'mgrs', last: null };

function ggParse() {
  const m = GoToGrid.mode;
  if (m === 'deg') {
    const lat = parseFloat($('gg-deg-lat').value), lng = parseFloat($('gg-deg-lng').value);
    if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat, lng };
  }
  if (m === 'mgrs') {
    return GRID.mgrsToLatLon($('gg-mgrs-in').value);
  }
  if (m === 'utm') {
    const zone = $('gg-utm-zone').value, band = $('gg-utm-band').value.trim();
    const hemi = $('gg-utm-hemi').value === 'S';
    return GRID.utmToLatLon(zone, band ? band.toUpperCase() : null, $('gg-utm-e').value, $('gg-utm-n').value, hemi);
  }
  // dms
  const lat = GRID.dmsToDeg($('gg-lat-d').value, $('gg-lat-m').value, $('gg-lat-s').value, ggHemi('gg-lat-hemi'), true);
  const lng = GRID.dmsToDeg($('gg-lng-d').value, $('gg-lng-m').value, $('gg-lng-s').value, ggHemi('gg-lng-hemi'), false);
  if (lat == null || lng == null) return null;
  return { lat, lng };
}

function ggHemi(id) {
  const b = document.querySelector('#' + id + ' button.on');
  return b ? b.dataset.h : 'N';
}

function ggPaintPreview() {
  const p = ggParse();
  const el0 = $('gg-preview');
  if (!p) { el0.textContent = ''; return; }
  const m = GRID.mgrsFromLatLon(p.lat, p.lng, 4);
  const u = GRID.utmFromLatLon(p.lat, p.lng);
  el0.textContent = (m ? m + '  \u00b7  ' : '') + (u ? 'UTM ' + u.zone + u.band + ' ' + Math.round(u.easting) + 'E ' + Math.round(u.northing) + 'N  \u00b7  ' : '') + fmtCoord(p.lat, p.lng);
}

function ggSetMode(mode) {
  GoToGrid.mode = mode;
  document.querySelectorAll('#gg-mode button').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
  ['deg', 'mgrs', 'utm', 'dms'].forEach(k => $('gg-' + k).classList.toggle('hidden', k !== mode));
  ggPaintPreview();
}

/** Fill every input from a lat/lng (My position / current target). */
function ggFill(p) {
  if (!p) { toast('No GPS fix yet'); return; }
  $('gg-deg-lat').value = p.lat.toFixed(6);
  $('gg-deg-lng').value = p.lng.toFixed(6);
  const m = GRID.mgrsFromLatLon(p.lat, p.lng, 4);
  if (m) $('gg-mgrs-in').value = m;
  const u = GRID.utmFromLatLon(p.lat, p.lng);
  if (u) {
    $('gg-utm-zone').value = u.zone;
    $('gg-utm-band').value = u.band;
    $('gg-utm-hemi').value = p.lat >= 0 ? 'N' : 'S';
    $('gg-utm-e').value = Math.round(u.easting);
    $('gg-utm-n').value = Math.round(u.northing);
  }
  const d = GRID.degToDms(p.lat, true), n = GRID.degToDms(p.lng, false);
  $('gg-lat-d').value = d.deg; $('gg-lat-m').value = d.min; $('gg-lat-s').value = d.sec;
  $('gg-lng-d').value = n.deg; $('gg-lng-m').value = n.min; $('gg-lng-s').value = n.sec;
  document.querySelectorAll('#gg-lat-hemi button').forEach(b => b.classList.toggle('on', b.dataset.h === d.hemi));
  document.querySelectorAll('#gg-lng-hemi button').forEach(b => b.classList.toggle('on', b.dataset.h === n.hemi));
  ggPaintPreview();
}

function ggGo() {
  const p = ggParse();
  if (!p) { toast('Check the coordinates'); return; }
  GoToGrid.last = p;
  map.setView([p.lat, p.lng], Math.max(map.getZoom(), 15));
  if (window.Compass) {
    Compass.setTarget(p.lat, p.lng, 'Grid target');
    toast('Grid target set \u00b7 ' + (GRID.mgrsFromLatLon(p.lat, p.lng, 4) || fmtCoord(p.lat, p.lng)));
  }
  closeModal('grid-modal');
}

function ggNavigate() {
  const p = ggParse();
  if (!p) { toast('Check the coordinates'); return; }
  GoToGrid.last = p;
  if (window.Compass) Compass.setTarget(p.lat, p.lng, 'Grid target');
  closeModal('grid-modal');
  openCompass();
}

function initGoToGrid() {
  $('grid-btn').addEventListener('click', () => {
    // prefill from the existing compass target, else my live or last GPS position
    const t = (window.Compass && Compass.target) || lastSeen || lastGpsFix;
    if (t) ggFill(t);
    openModal('grid-modal');
    ggPaintPreview();
  });
  document.querySelectorAll('#gg-mode button').forEach(b =>
    b.addEventListener('click', () => ggSetMode(b.dataset.m)));
  document.querySelectorAll('#gg-lat-hemi button, #gg-lng-hemi button').forEach(b =>
    b.addEventListener('click', () => {
      b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      ggPaintPreview();
    }));
  document.querySelectorAll('#grid-modal input').forEach(i => i.addEventListener('input', ggPaintPreview));
  $('gg-go').addEventListener('click', ggGo);
  $('gg-navigate').addEventListener('click', ggNavigate);
  $('gg-me').addEventListener('click', async () => ggFill(await locateOnce() || lastSeen));
  ggSetMode('mgrs');
}
