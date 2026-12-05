// XTactics - the Leaflet map: base layers (satellite / topo), label overlays,
// and the tap handling that decides whether a tap drops a pin.
'use strict';

const MIDWEST = [39.5, -89.5];   // default view: US Midwest (MO/IL border)
const START_ZOOM = 6;
const POPUP_OPTS = { className: 'tk-popup', autoPanPaddingTopLeft: [16, 76], autoPanPaddingBottomRight: [16, 20] };

const map = L.map('map', { center: MIDWEST, zoom: START_ZOOM, zoomControl: true, worldCopyJump: true });

// Reference overlays live in their own pane above the base maps
map.createPane('refPane');
map.getPane('refPane').style.zIndex = 210;

const satLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, maxNativeZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' });
const topoLayer = L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, maxNativeZoom: 15, attribution: 'Topo &copy; USGS The National Map' });
// roads (with route shields) + place names, only on satellite (USGS topo has its own)
const roadsLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, maxNativeZoom: 19, opacity: 0.9, interactive: false, pane: 'refPane' });
const placesLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  { maxZoom: 19, maxNativeZoom: 19, interactive: false, pane: 'refPane' });

function satOn() { return View.base !== 'topo'; }

/** Put the right base + overlay layers on the map for View.base / View.labels. */
function applyBaseLayers() {
  if (satOn()) { topoLayer.remove(); satLayer.addTo(map); }
  else { satLayer.remove(); topoLayer.addTo(map); }
  if (satOn() && View.labels) { roadsLayer.addTo(map); placesLayer.addTo(map); }
  else { roadsLayer.remove(); placesLayer.remove(); }
  const lb = $('labels-btn');
  if (lb) lb.classList.toggle('on', View.labels);
}

// Side control: swap satellite <-> topo
const BaseControl = L.Control.extend({
  options: { position: 'topright' },
  onAdd: function () {
    const div = L.DomUtil.create('div', 'leaflet-control tk-base-ctl');
    const bSat = L.DomUtil.create('button', 'tk-base-btn', div);
    const bTopo = L.DomUtil.create('button', 'tk-base-btn', div);
    bSat.innerHTML = TK_ICON.sat + '<span>Sat</span>';
    bTopo.innerHTML = TK_ICON.topo + '<span>Topo</span>';
    bSat.title = 'Satellite imagery';
    bTopo.title = 'Topographic map (contours + elevations)';
    const paint = () => { bSat.classList.toggle('on', satOn()); bTopo.classList.toggle('on', !satOn()); };
    const setBase = which => { View.base = which; saveView(); applyBaseLayers(); paint(); };
    bSat.addEventListener('click', e => { e.stopPropagation(); setBase('sat'); });
    bTopo.addEventListener('click', e => { e.stopPropagation(); setBase('topo'); });
    paint();
    return div;
  }
});

function toggleLabels() {
  View.labels = !View.labels;
  saveView();
  applyBaseLayers();
}

// ---------------------------------------------------------------- pin shrink on zoom-out
// Pins are TINY by default and only reach full size when you zoom right in (Jordan's call):
// 100% at zoom >= 17, -8% per zoom level down, floor 35% at street-block view. Name labels
// hide entirely below 62% so a crowded area stays readable. The Leaflet hit-box never shrinks,
// so even a 35% pin keeps its full-size tap target.
function updatePinScale() {
  const z = map.getZoom();
  const s = Math.max(0.35, Math.min(1, 1 - (17 - z) * 0.08));
  const cont = map.getContainer();   // not "el": el() is the DOM helper from util.js
  cont.style.setProperty('--pin-scale', s.toFixed(3));
  cont.classList.toggle('pin-tiny', s < 0.62);
}

/** Fly to a spot and open whatever popup the caller wants. */
function focusOn(lat, lng, zoom) {
  map.setView([lat, lng], Math.max(map.getZoom(), zoom || 16));
}

// ---------------------------------------------------------------- tap handling
// Tap/click the map to drop a pin. Taps that belong to a popup, control, or the
// tap that dismisses an open popup must never drop a pin (FRED 2026-12-01 fix,
// keep these guards: popupIsOpen / tapDismissesPopup / NO_PIN_TAP / stopPropagation).
let popupIsOpen = false;
let tapDismissesPopup = false;

const NO_PIN_TAP = '.leaflet-popup, .leaflet-control, .leaflet-marker-icon, .leaflet-tooltip, ' +
  '.leaflet-interactive, #rail, #hint, #elev-hud, #route-info, #lightbox, #gps-info, #draw-bar, #pen-bar, #menu, .xt-modal';

function initMap() {
  applyBaseLayers();
  map.addControl(new BaseControl());

  // the zoom control lives in the left tool rail, not in a map corner
  const rz = $('rail-zoom');
  if (rz) { map.zoomControl.addTo(map); rz.appendChild(map.zoomControl.getContainer()); }

  // pin shrink on zoom-out (run once now, then on every zoom change)
  updatePinScale();
  map.on('zoomend', updatePinScale);

  map.on('popupopen', () => { popupIsOpen = true; });
  map.on('popupclose', () => { popupIsOpen = false; });
  // 'preclick' fires before Leaflet's own close-popup-on-click handler, so this
  // remembers whether this tap is the one that closes an open popup.
  map.on('preclick', () => { tapDismissesPopup = popupIsOpen; });

  map.on('click', (e) => {
    const t = e.originalEvent && e.originalEvent.target;
    const onUI = t && (t.isConnected === false || (t.closest && t.closest(NO_PIN_TAP)));
    const dismissed = tapDismissesPopup;
    tapDismissesPopup = false;
    closeMenu();

    if (isDrawing()) {
      // while drawing only bars/controls swallow the tap - map AND existing lines still add vertices
      const onBar = t && (t.isConnected === false ||
        (t.closest && t.closest('#rail, #draw-bar, #pen-bar, #gps-info, #lightbox, .leaflet-control, .leaflet-popup')));
      if (drawMode.suppressClick) { drawMode.suppressClick = false; return; }  // end of a swipe
      if (!onBar) addVertex(e.latlng);
      return;
    }
    if (dismissed) return;   // this tap only closes the popup
    if (onUI) return;        // tap landed on UI (or UI that re-rendered), not the map
    if (window.Compass && Compass.pickMode) { Compass.setTarget(e.latlng.lat, e.latlng.lng); return; }
    const pin = addPin(e.latlng.lat, e.latlng.lng);
    openPinPopup(pin);
  });

  // Clicking inside a popup must NOT reach the map either. Leaflet's disableClickPropagation
  // only flags the element; popup buttons re-render the popup (detaching e.target), so the
  // flag is never found and the tap used to fall through to the map and drop a new pin.
  // A real stopPropagation on the popup element stops the click before it reaches the map.
  map.on('popupopen', (e) => {
    const pel = e.popup.getElement();
    if (pel) {
      L.DomEvent.disableClickPropagation(pel);
      L.DomEvent.disableScrollPropagation(pel);
      L.DomEvent.on(pel, 'click', L.DomEvent.stopPropagation);
    }
    map.getContainer().classList.add('tk-popup-open');
  });
  map.on('popupclose', () => { map.getContainer().classList.remove('tk-popup-open'); });

  // remember where the user was looking
  const v = Store.get('xt.mapview.v1', null);
  if (v && typeof v.lat === 'number') map.setView([v.lat, v.lng], v.z || START_ZOOM);
  updatePinScale();
  map.on('moveend', () => {
    const c = map.getCenter();
    Store.set('xt.mapview.v1', { lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5), z: map.getZoom() });
  });
}
