// XTactics - coordinate conversions: decimal degrees, degrees/minutes/seconds,
// UTM (WGS84 Transverse Mercator, Snyder formulas) and MGRS (via vendor/mgrs.js).
// Also bearing / mil helpers used by the compass and navigation.
'use strict';

const GRID = {
  // ---------------------------------------------------------------- MGRS
  /** lat/lng -> formatted MGRS like "15S NC 44617 91300" (null in polar regions). */
  mgrsFromLatLon(lat, lng, digits) {
    if (typeof window.mgrs === 'undefined') return null;
    try {
      const s = window.mgrs.forward([lng, lat], digits || 5);
      if (!s) return null;
      const m = /^(\d{1,2})([A-X])([A-Z]{2})(\d+)$/.exec(s.toUpperCase());
      if (!m) return null;
      const d = m[4], h = d.length / 2;
      return m[1] + m[2] + ' ' + m[3] + ' ' + d.slice(0, h) + ' ' + d.slice(h);
    } catch (e) { return null; }
  },

  /**
   * Parse "15S NC 44617 91300" / "15snc4461791300" -> {lat,lng} or null.
   * Same number of digits for easting and northing (2-5 each).
   */
  mgrsToLatLon(text) {
    if (typeof window.mgrs === 'undefined') return null;
    let s = String(text || '').toUpperCase().replace(/[\s\-_]+/g, '');
    const m = /^(\d{1,2})([C-X])([A-HJ-NP-Z]{2})(\d+)$/.exec(s);
    if (!m) return null;
    const digits = m[4].length;
    if (digits < 2 || digits > 10 || digits % 2) return null;
    try {
      const p = window.mgrs.toPoint(s);
      if (!p || typeof p[0] !== 'number' || !isFinite(p[0])) return null;
      return { lat: p[1], lng: p[0] };
    } catch (e) { return null; }
  },

  // ---------------------------------------------------------------- UTM (WGS84)
  utmFromLatLon(lat, lng) {
    if (lat < -80 || lat > 84) return null;
    // Norway / Svalbard zone exceptions
    let zone = Math.floor((lng + 180) / 6) + 1;
    if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) zone = 32;
    if (lat >= 72 && lat < 84) {
      if (lng >= 0 && lng < 9) zone = 31;
      else if (lng >= 9 && lng < 21) zone = 33;
      else if (lng >= 21 && lng < 33) zone = 35;
      else if (lng >= 33 && lng < 42) zone = 37;
    }
    const A = 6378137, F = 1 / 298.257223563;
    const e2 = F * (2 - F), ep2 = e2 / (1 - e2), k0 = 0.9996;
    const rad = Math.PI / 180;
    const latR = lat * rad;
    const lon0 = ((zone - 1) * 6 - 180 + 3) * rad;
    const sinP = Math.sin(latR), cosP = Math.cos(latR), tanP = Math.tan(latR);
    const N = A / Math.sqrt(1 - e2 * sinP * sinP);
    const T = tanP * tanP, C = ep2 * cosP * cosP;
    const Aa = cosP * (lng * rad - lon0);
    const M = A * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256) * latR
      - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 * e2 * e2 / 1024) * Math.sin(2 * latR)
      + (15 * e2 * e2 / 256 + 45 * e2 * e2 * e2 / 1024) * Math.sin(4 * latR)
      - (35 * e2 * e2 * e2 / 3072) * Math.sin(6 * latR));
    let E = k0 * N * (Aa + (1 - T + C) * Aa * Aa * Aa / 6
      + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(Aa, 5) / 120) + 500000;
    let Nn = k0 * (M + N * tanP * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(Aa, 4) / 24
      + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(Aa, 6) / 720));
    if (lat < 0) Nn += 10000000;
    return { zone, easting: E, northing: Nn, band: GRID.utmBand(lat) };
  },

  /** Latitude band letter (C..X, skips I and O). */
  utmBand(lat) {
    if (lat < -80 || lat > 84) return null;
    const letters = 'CDEFGHJKLMNPQRSTUVWXX';   // index = floor((lat+80)/8)
    return letters.charAt(Math.floor((lat + 80) / 8));
  },

  // southern = true (or band letter C..M) -> northing counted from the equator southward
  utmToLatLon(zone, band, easting, northing, southern) {
    zone = parseInt(zone, 10);
    const e = parseFloat(easting), n = parseFloat(northing);
    if (!(zone >= 1 && zone <= 60) || !isFinite(e) || !isFinite(n)) return null;
    if (e <= 0 || e >= 1400000 || n < 0 || n >= 10000000) return null;
    if (band) { const b = String(band).toUpperCase(); if (b) southern = b < 'N'; }
    const A = 6378137, F = 1 / 298.257223563;
    const e2 = F * (2 - F), ep2 = e2 / (1 - e2), k0 = 0.9996, rad = Math.PI / 180;
    const x = e - 500000;
    const ny = southern ? n - 10000000 : n;
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const M = ny / k0;
    const mu = M / (A * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256));
    const phi1 = mu + (3 * e1 / 2 - 27 * Math.pow(e1, 3) / 32) * Math.sin(2 * mu)
      + (21 * e1 * e1 / 16 - 55 * Math.pow(e1, 4) / 32) * Math.sin(4 * mu)
      + (151 * Math.pow(e1, 3) / 96) * Math.sin(6 * mu);
    const C1 = ep2 * Math.cos(phi1) * Math.cos(phi1);
    const T1 = Math.tan(phi1) * Math.tan(phi1);
    const R1 = A * (1 - e2) / Math.pow(1 - e2 * Math.sin(phi1) * Math.sin(phi1), 1.5);
    const Nn1 = A / Math.sqrt(1 - e2 * Math.sin(phi1) * Math.sin(phi1));
    const D = x / (Nn1 * k0);
    let lat = phi1 - (Nn1 * Math.tan(phi1) / R1) * (D * D / 2
      - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4) / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6) / 720);
    const lon0 = ((zone - 1) * 6 - 180 + 3) * rad;
    let lng = (D - (1 + 2 * T1 + C1) * Math.pow(D, 3) / 6
      + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5) / 120) / Math.cos(phi1);
    lat = lat / rad; lng = lon0 / rad + lng / rad;
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat, lng };
  },

  // ---------------------------------------------------------------- degrees / DMS
  /** "38.627" or "38 37 37.2" + hemisphere -> decimal degrees (null when bad). */
  dmsToDeg(deg, min, sec, hemi, isLat) {
    const d = parseFloat(deg);
    if (!isFinite(d)) return null;
    const m = parseFloat(min) || 0, s = parseFloat(sec) || 0;
    if (m < 0 || s < 0 || m >= 60 || s >= 60) return null;
    let v = Math.abs(d) + m / 60 + s / 3600;
    const h = String(hemi || '').toUpperCase();
    if (h === 'S' || h === 'W') v = -v;
    else if (h !== 'N' && h !== 'E') {
      // no hemisphere: sign from the degrees field; sanity-check the range
      if (d < 0) v = -v;
    }
    const lim = isLat ? 90 : 180;
    if (v < -lim || v > lim) return null;
    return v;
  },

  /** decimal degrees -> {deg,min,sec,hemi} for filling DMS inputs. */
  degToDms(v, isLat) {
    const hemi = (isLat ? (v >= 0 ? 'N' : 'S') : (v >= 0 ? 'E' : 'W'));
    const a = Math.abs(v);
    let deg = Math.floor(a), min = Math.floor((a - deg) * 60), sec = (a - deg - min / 60) * 3600;
    sec = Math.round(sec * 10) / 10;
    if (sec >= 60) { sec -= 60; min++; }
    if (min >= 60) { min -= 60; deg++; }
    return { deg, min, sec, hemi };
  },

  // ---------------------------------------------------------------- helpers
  /** True bearing a->b in degrees (0-360). */
  bearing(a, b) {
    const rad = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
    const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
      Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  },

  toMils(deg) { return Math.round(deg * 6400 / 360) % 6400; },

  /** "T 047° / 0836 MILS" style readout. */
  headingText(deg) {
    if (deg == null || !isFinite(deg)) return 'T —';
    const d = ((Math.round(deg) % 360) + 360) % 360;
    const dd = d === 360 ? 0 : d;
    return 'T ' + dd + '° / ' + String(GRID.toMils(dd)).padStart(4, '0') + ' MILS';
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = GRID;
