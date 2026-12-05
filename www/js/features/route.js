// XTactics - ROUTE: a yellow line through your own visible pins (in the order you
// dropped them) with per-leg distance labels. Tap a leg to name it / add notes / photos.
'use strict';

let routeData = { on: false, legs: [] };   // legs: [{a, b, name, msgs[], photos[]}] (a/b = pin ids)
const routeLayer = L.layerGroup();
const routeLegObjs = new Map();   // "a-b" -> invisible hit polyline
let lastLegKey = null;

function loadRoute() {
  const r = Store.get(KEYS.route, null);
  if (r && typeof r === 'object') routeData = Object.assign(routeData, r);
  if (!Array.isArray(routeData.legs)) routeData.legs = [];
}
function saveRoute() { Store.set(KEYS.route, routeData); return true; }

const legKeyOf = (a, b) => a.id + '-' + b.id;
function legData(a, b, create) {
  let ld = routeData.legs.find(x => x.a === a.id && x.b === b.id);
  if (!ld && create) { ld = { a: a.id, b: b.id, name: '', msgs: [], photos: [] }; routeData.legs.push(ld); }
  return ld;
}

/** Pins the route runs through: my own, visible, non-event pins in drop order. */
function routePins() { return pins.filter(p => !p.src && !p.ev && itemVisible(p)).sort((a, b) => a.id - b.id); }

function refreshRoutePopup() {
  const k = lastLegKey;
  map.closePopup();
  drawRoute();
  if (k && routeLegObjs.has(k)) routeLegObjs.get(k).openPopup();
  else lastLegKey = null;
}

function legPopup(a, b) {
  const div = el('div', 'pin-pop');
  div.appendChild(el('div', 'line-stats', a.name + ' \u2192 ' + b.name + ' \u00b7 ' + fmtDist(haversineMi(a, b))));
  const ld = legData(a, b, true);
  const nameInp = el('input', 'pin-name-input');
  nameInp.placeholder = 'Name this leg';
  nameInp.value = ld.name || '';
  nameInp.addEventListener('change', () => { ld.name = nameInp.value.trim(); saveRoute(); });
  div.appendChild(nameInp);
  div.appendChild(buildMsgSection(ld, saveRoute, refreshRoutePopup));
  const ph = buildPhotoSection(ld, saveRoute, refreshRoutePopup);
  if (ph) div.appendChild(ph);
  const actions = el('div', 'pin-actions');
  actions.appendChild(iconBtn('camera', 'Add photo', '', () => pickPhotos(ld, saveRoute, refreshRoutePopup)));
  actions.appendChild(iconBtn('trash', 'Delete notes', '', () => {
    routeData.legs = routeData.legs.filter(x => !(x.a === a.id && x.b === b.id));
    saveRoute(); map.closePopup(); drawRoute();
  }));
  div.appendChild(actions);
  return div;
}

function drawRoute() {
  const info = $('route-info');
  routeLayer.clearLayers();
  routeLegObjs.clear();
  if (!routeData.on) { info.classList.add('hidden'); if (map.hasLayer(routeLayer)) map.removeLayer(routeLayer); return; }
  const pts = routePins();
  // drop notes for legs whose pins are gone (but keep empty-pin checks cheap)
  const ids = new Set(pins.map(p => p.id));
  routeData.legs = routeData.legs.filter(x => ids.has(x.a) && ids.has(x.b) &&
    (x.name || (x.msgs && x.msgs.length) || (x.photos && x.photos.length)));
  if (pts.length < 2) { info.textContent = 'Route: add 2+ pins'; info.classList.remove('hidden'); return; }
  L.polyline(pts.map(p => [p.lat, p.lng]), { color: '#facc15', weight: 4, opacity: 0.95, interactive: false }).addTo(routeLayer);
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const d = haversineMi(a, b);
    total += d;
    L.marker([(a.lat + b.lat) / 2, (a.lng + b.lng) / 2], {
      icon: L.divIcon({ className: 'tk-dlabel', html: '<span>' + fmtDist(d) + '</span>', iconSize: null }),
      interactive: false, keyboard: false
    }).addTo(routeLayer);
    // invisible fat hit-line per leg: tap it to attach notes/photos
    const hit = L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { weight: 22, opacity: 0, fill: false, lineCap: 'round' });
    const key = legKeyOf(a, b);
    hit.bindPopup(() => legPopup(a, b), { className: 'tk-popup', autoPanPadding: [16, 90] });
    hit.on('popupopen', () => { lastLegKey = key; });
    hit.on('popupclose', () => { if (lastLegKey === key) lastLegKey = null; });
    hit.addTo(routeLayer);
    routeLegObjs.set(key, hit);
  }
  info.textContent = 'Route ' + fmtDist(total) + ' \u00b7 ' + plural(pts.length - 1, 'leg') + ' \u00b7 tap a leg for notes';
  info.classList.remove('hidden');
  if (!map.hasLayer(routeLayer)) routeLayer.addTo(map);
}

function toggleRoute() {
  routeData.on = !routeData.on;
  $('route-btn').classList.toggle('on', routeData.on);
  saveRoute();
  drawRoute();
}
