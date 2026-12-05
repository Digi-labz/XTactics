// XTactics - what is visible on the map.
//  * Shared layers: everything a friend sent you is tagged src=<their profile id> and
//    grouped under their username. Untick a user to hide their stuff; delete to remove it.
//  * Global pins: pins marked Global show for everyone who has them, unless the
//    "Global pins" box is unticked.
//  * Owner filter: All / Mine / Others (from TakNav).
'use strict';

let layers = Store.get(KEYS.layers, {});   // {senderId: {id, name, callsign, visible, last}}
function saveLayers() { Store.set(KEYS.layers, layers); }

/** Make sure a sender has a layer entry (called when their items arrive). */
function registerLayer(id, name, callsign) {
  if (!id) return null;
  const L0 = layers[id] || (layers[id] = { id, name: name || 'Unknown', callsign: '', visible: true, first: Date.now() });
  if (name) L0.name = name;
  if (callsign != null) L0.callsign = callsign;
  L0.last = Date.now();
  return L0;
}

function layerVisible(src) { return !src || !layers[src] || layers[src].visible !== false; }

/** The single visibility rule used by pins, lines and tracks. */
function itemVisible(it) {
  if (it.global) { if (!View.global) return false; }
  else if (it.src && !layerVisible(it.src)) return false;
  if (View.filter === 'mine') return isMine(it);
  if (View.filter === 'others') return !isMine(it);
  return true;
}

/** Re-apply visibility to everything on the map. */
function applyVisibility() {
  syncPinMarkers();
  renderAllLines();
  drawTracks();
  drawRoute();
  updateCount();
  paintGpsInfo();
  paintFilterBtn();
}

function layerCounts(id) {
  const n = { pins: 0, lines: 0, tracks: 0 };
  pins.forEach(p => { if (p.src === id) n.pins++; });
  lines.forEach(l => { if (l.src === id) n.lines++; });
  tracks.forEach(t => { if (t.src === id) n.tracks++; });
  return n;
}

function deleteLayer(id) {
  const name = layers[id] ? layers[id].name : 'this user';
  if (!window.confirm('Remove everything ' + name + ' shared with you from your map?')) return;
  pins.filter(p => p.src === id).forEach(p => removePinMarker(p.id));
  pins = pins.filter(p => p.src !== id);
  lines = lines.filter(l => l.src !== id);
  tracks = tracks.filter(t => t.src !== id);
  delete layers[id];
  saveLayers(); savePins(); saveLines(); saveTracks();
  if (typeof Sync !== 'undefined') Sync.unfollow(id);
  applyVisibility();
  renderLayersPanel();
  toast(name + ' removed from your map');
}

// ---------------------------------------------------------------- owner filter
const FILTER_LABELS = { all: 'All', mine: 'Mine', others: 'Others' };
function setFilter(f) { View.filter = f; saveView(); applyVisibility(); renderLayersPanel(); }
function paintFilterBtn() {
  const b = $('filter-btn');
  if (!b) return;
  const bl = b.querySelector('.bl');
  if (bl) bl.textContent = 'Show: ' + (FILTER_LABELS[View.filter] || 'All');
  b.classList.toggle('on', View.filter !== 'all');
}

// ---------------------------------------------------------------- layers panel
function renderLayersPanel() {
  const box = $('ly-body');
  if (!box) return;
  box.textContent = '';

  // owner filter
  const seg = el('div', 'xt-seg');
  ['all', 'mine', 'others'].forEach(f => {
    const b = el('button', View.filter === f ? 'on' : '', FILTER_LABELS[f]);
    b.addEventListener('click', () => setFilter(f));
    seg.appendChild(b);
  });
  box.appendChild(el('div', 'am-sub', 'Show'));
  box.appendChild(seg);

  // global pins
  const nGlobal = pins.filter(p => p.global).length;
  const g = el('label', 'xt-check');
  const gc = el('input'); gc.type = 'checkbox'; gc.checked = View.global; gc.id = 'ly-global';
  gc.addEventListener('change', () => { View.global = gc.checked; saveView(); applyVisibility(); });
  g.append(gc, el('span', 'xt-check-txt', 'Global pins'), el('span', 'ct', String(nGlobal)));
  box.appendChild(g);

  // shared users
  box.appendChild(el('div', 'am-sub', 'Shared with me'));
  const ids = Object.keys(layers).sort((a, b) => (layers[b].last || 0) - (layers[a].last || 0));
  if (!ids.length) {
    box.appendChild(el('div', 'am-empty', 'Nothing shared with you yet. When a friend sends you an XTactics link, their pins show up here under their username.'));
  }
  ids.forEach(id => {
    const ly = layers[id];
    const n = layerCounts(id);
    const row = el('div', 'xt-user-row');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = ly.visible !== false;
    cb.dataset.layer = id;
    cb.addEventListener('change', () => { ly.visible = cb.checked; saveLayers(); applyVisibility(); });
    const info = el('div', 'xt-user-info');
    info.appendChild(el('div', 'nm', displayName(ly.name, ly.callsign)));
    const bits = [];
    if (n.pins) bits.push(plural(n.pins, 'pin'));
    if (n.lines) bits.push(plural(n.lines, 'line'));
    if (n.tracks) bits.push(plural(n.tracks, 'track'));
    info.appendChild(el('div', 'ct', (bits.join(' \u00b7 ') || 'empty') + (ly.last ? ' \u00b7 updated ' + new Date(ly.last).toLocaleString() : '')));
    const zoom = el('button', 'xt-mini', 'Zoom');
    zoom.addEventListener('click', () => { zoomToLayer(id); closeModal('layers-modal'); });
    const del = el('button', 'xt-mini danger', '\u2715');
    del.title = 'Remove their items from my map';
    del.addEventListener('click', () => deleteLayer(id));
    row.append(cb, info, zoom, del);
    box.appendChild(row);
  });
}

function zoomToLayer(id) {
  const pts = [];
  pins.forEach(p => { if (p.src === id) pts.push([p.lat, p.lng]); });
  lines.forEach(l => { if (l.src === id) l.pts.forEach(p => pts.push([p.lat, p.lng])); });
  tracks.forEach(t => { if (t.src === id) t.pts.forEach(p => pts.push([p.lat, p.lng])); });
  if (!pts.length) { toast('Nothing to show'); return; }
  map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 17 });
}

function openLayers() { renderLayersPanel(); openModal('layers-modal'); }
