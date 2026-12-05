// XTactics - pins: data, markers, labels and the pin popup.
// Pin shape: {id, uid, lat, lng, name, color, shape, icon, photos[], msgs[],
//             owner, ownerId, ts, upd, src?, global?, shared?, ev?}
//   id      local number (route legs use it)      uid  stable id shared between phones
//   src     sender's profile id when it came from someone else (their "layer")
//   global  shows on everyone's map who has it     ev   event details (see events.js)
'use strict';

let pins = [];
const markers = new Map();   // pin.id -> L.marker
let nextId = 1;

function loadPins() {
  pins = Store.get(KEYS.pins, []);
  if (!Array.isArray(pins)) pins = [];
  pins = pins.filter(p => p && typeof p.lat === 'number' && typeof p.lng === 'number');
  pins.forEach(normalizePin);
  nextId = pins.reduce((m, p) => Math.max(m, p.id || 0), 0) + 1;
  pins.forEach(p => { if (!p.id) p.id = nextId++; });
}

function normalizePin(p) {
  p.uid = p.uid || uid('P');
  p.name = p.name || 'Pin';
  p.color = p.color || COLORS[0][1];
  p.shape = SHAPES.includes(p.shape) ? p.shape : 'pin';
  p.icon = p.icon || '';
  p.photos = Array.isArray(p.photos) ? p.photos : [];
  p.msgs = Array.isArray(p.msgs) ? p.msgs : [];
  p.owner = p.owner || 'Unknown';
  if (p.ts === undefined) p.ts = null;
  p.upd = p.upd || p.ts || 0;
  if (p.lock === undefined) p.lock = true;   // a placed pin is locked; the popup can unlock it
  return p;
}

/** May this pin be dragged at all? Mine, or a global pin someone shared. Never a live-position pin. */
function pinMovable(pin) { return !pin.isLoc && (!pin.src || !!pin.global); }
/** Movable AND unlocked in its popup (that is what makes the marker draggable). */
function pinUnlocked(pin) { return pinMovable(pin) && pin.lock === false; }

/** Apply the lock state to the marker (draggable + badge). Recreates it: Leaflet only
 *  builds the drag handler when the marker is created with draggable:true. */
function refreshPinLock(pin) {
  const m = markers.get(pin.id);
  const wasOpen = !!(m && m.isPopupOpen && m.isPopupOpen());
  if (m) removePinMarker(pin.id);
  createMarker(pin);
  if (wasOpen) openPinPopup(pin);
}

let storageWarned = false;
function savePins() {
  if (!Store.set(KEYS.pins, pins)) {
    if (!storageWarned) {
      storageWarned = true;
      window.alert('Phone storage is full - the last change could not be saved. Remove a photo or two.');
    }
    return false;
  }
  updateCount();
  drawRoute();
  if (typeof Sync !== 'undefined') Sync.queuePush();
  return true;
}

function touch(item) { item.upd = Date.now(); }

function updateCount() {
  const total = pins.length;
  const vis = pins.filter(itemVisible).length;
  const c = $('count');
  if (!c) return;
  // left-rail square: a number only ("12" or "9/12" while filtered); the words live in the tooltip
  c.textContent = vis === total ? String(total) : vis + '/' + total;
  const box = $('rail-count');
  if (box) box.title = plural(vis, 'pin') + ' on the map' + (vis === total ? '' : ' (of ' + total + ')');
}

/** Owner + date tag text, e.g. "JORDAN · 12/2". */
function pinTagText(p) {
  const parts = [];
  if (p.owner) parts.push(String(p.owner).toUpperCase());
  if (p.ts) parts.push(shortDate(p.ts));
  return parts.join(' \u00b7 ');
}

function updateLabel(pin) {
  const m = markers.get(pin.id);
  if (!m) return;
  m.closeTooltip();
  m.unbindTooltip();
  if (!pin.name || pin.showLabel === false) return;
  let html = esc(pin.ev ? (pin.ev.title || pin.name) : pin.name);
  if (pin.ev && pin.ev.at) html += '<span class="tk-tag xt-ev-tag">' + esc(fmtCountdown(pin.ev.at)) + '</span>';
  if (View.tags) { const t = pinTagText(pin); if (t) html += '<span class="tk-tag">' + esc(t) + '</span>'; }
  m.bindTooltip(html, { permanent: true, direction: 'bottom', offset: [0, 2], className: 'tk-label' });
}

function refreshAllLabels() { pins.forEach(updateLabel); renderAllLines(); }

function addPin(lat, lng, name) {
  const pin = normalizePin(Object.assign({
    id: nextId, uid: uid('P'), lat, lng, name: name || ('Pin ' + nextId),
    color: myColor(), shape: 'pin', icon: '', photos: [], msgs: []
  }, ownerStamp()));
  nextId++;
  pins.push(pin);
  createMarker(pin);
  savePins();
  hideHint();
  return pin;
}

function createMarker(pin) {
  const marker = L.marker([pin.lat, pin.lng], { draggable: pinUnlocked(pin), icon: iconFor(pin) });
  if (itemVisible(pin)) marker.addTo(map);
  marker.bindPopup(() => pinPopup(pin, marker), POPUP_OPTS);
  marker.on('dragend', () => {
    const ll = marker.getLatLng();
    pin.lat = ll.lat; pin.lng = ll.lng; touch(pin);
    savePins();
  });
  markers.set(pin.id, marker);
  updateLabel(pin);
  return marker;
}

/** Rebuild a pin's marker icon + label after its data changed (e.g. from a share). */
function repaintPin(pin) {
  const m = markers.get(pin.id);
  if (!m) { createMarker(pin); return; }
  m.setLatLng([pin.lat, pin.lng]);
  m.setIcon(iconFor(pin));
  updateLabel(pin);
}

function removePinMarker(id) {
  const m = markers.get(id);
  if (m) { if (m.isPopupOpen && m.isPopupOpen()) map.closePopup(); m.remove(); markers.delete(id); }
}

function removePin(id) {
  const pin = pins.find(p => p.id === id);
  if (!pin) return;
  if (pin.ev) cancelEventReminders(pin);
  if (isMine(pin) && (pin.shared || pin.global || Settings.gdGroup)) rememberDeleted(pin.uid);
  pins = pins.filter(p => p.id !== id);
  removePinMarker(id);
  savePins();
}

/** Show/hide markers to match itemVisible(). */
function syncPinMarkers() {
  pins.forEach(p => {
    const m = markers.get(p.id);
    if (!m) return;
    if (itemVisible(p)) { if (!map.hasLayer(m)) m.addTo(map); }
    else if (map.hasLayer(m)) { if (m.isPopupOpen && m.isPopupOpen()) map.closePopup(); m.remove(); }
  });
}

function refreshPopup(pin) {
  const m = markers.get(pin.id);
  if (m && m.isPopupOpen && m.isPopupOpen()) m.setPopupContent(pinPopup(pin, m));
}

function openPinPopup(pin) {
  const m = markers.get(pin.id);
  if (!m) return;
  if (!map.hasLayer(m)) m.addTo(map);
  m.openPopup();
}

function findPinByUid(u) { return pins.find(p => p.uid === u); }

// remember uids of shared items I deleted, so the next share tells friends to drop them
function rememberDeleted(u) {
  const t = Store.get(KEYS.tomb, []);
  t.push(u);
  Store.set(KEYS.tomb, t.slice(-300));
  if (typeof Sync !== 'undefined') Sync.deleteRemote(u);
}

// ---------------------------------------------------------------- pin popup
function pinPopup(pin, marker) {
  const div = el('div', 'pin-pop');
  const changed = (repaint) => { touch(pin); savePins(); if (repaint) marker.setIcon(iconFor(pin)); refreshPopup(pin); };

  // event header (countdown, responses, alert) for event pins
  if (pin.ev) div.appendChild(buildEventSection(pin));

  // name (label shown on the map under the pin)
  const nameInp = el('input', 'pin-name-input');
  nameInp.placeholder = 'Label for this pin';
  nameInp.value = pin.name;
  nameInp.addEventListener('change', () => {
    pin.name = nameInp.value.trim() || 'Pin ' + pin.id;
    touch(pin); savePins(); updateLabel(pin);
  });
  div.appendChild(nameInp);

  // owner / date / where it came from
  const own = el('div', 'pin-owner' + (isMine(pin) ? ' mine' : ''));
  own.textContent = (pinTagText(pin) || 'Unattributed') + (isMine(pin) ? ' (you)' : pin.src ? ' \u00b7 shared with you' : '');
  div.appendChild(own);

  if (pin.isLoc) {
    const locMeta = el('div', 'am-note mono');
    const ago = typeof fmtAgo === 'function' && pin.ts ? fmtAgo(pin.ts) : '';
    const srcLbl = pin.locSrc === 'net' ? 'Wi-Fi / Data' : 'GPS';
    locMeta.textContent = 'Live group location' + (ago ? ' \u00b7 ' + ago : '') + (pin.locAcc ? ' \u00b7 \u00b1' + Math.round(pin.locAcc) + ' m' : '') + ' \u00b7 ' + srcLbl;
    div.appendChild(locMeta);
  }

  // position lock lives as a LOCK/UNLOCK button in the bottom action row (see below)

  // coordinates (tap to copy) + open in Google Maps
  const co = el('div', 'xt-coords');
  const ct = el('button', 'xt-coord-txt', fmtCoord(pin.lat, pin.lng));
  ct.title = 'Copy coordinates';
  ct.addEventListener('click', async () => toast((await copyText(fmtCoord(pin.lat, pin.lng))) ? 'Coordinates copied' : fmtCoord(pin.lat, pin.lng)));
  const gm = el('button', 'xt-mini', 'Maps');
  gm.title = 'Open in Google Maps';
  gm.addEventListener('click', () => openExternal(mapsLink(pin.lat, pin.lng)));
  co.append(ct, gm);
  div.appendChild(co);

  if (!pin.ev) {
    // color
    const cRow = sectionRow('COLOR');
    COLORS.forEach(([cname, chex]) => {
      const sw = el('button', 'tk-swatch' + (pin.color === chex ? ' sel' : ''));
      sw.style.background = chex;
      sw.title = cname;
      sw.addEventListener('click', () => { pin.color = chex; changed(true); });
      cRow.appendChild(sw);
    });
    div.appendChild(cRow);

    // shape
    const sRow = sectionRow('PIN STYLE');
    SHAPES.forEach(sh => {
      const b = el('button', 'tk-iconbtn' + (pin.shape === sh ? ' sel' : ''));
      b.innerHTML = shapeSvgSmall(sh, pin.color);
      b.title = sh;
      b.addEventListener('click', () => { pin.shape = sh; changed(true); });
      sRow.appendChild(b);
    });
    div.appendChild(sRow);

    div.appendChild(buildIconPicker(pin, () => changed(true)));
  }

  // global toggle
  const gRow = el('label', 'xt-check xt-global-row');
  const gc = el('input'); gc.type = 'checkbox'; gc.checked = !!pin.global;
  gc.addEventListener('change', () => {
    pin.global = gc.checked;
    changed(true);
    toast(pin.global ? 'Global pin: goes to everyone you share or sync with' : 'No longer global');
  });
  gRow.append(gc, el('span', 'xt-check-txt', 'Global pin (on everyone\'s map)'));
  div.appendChild(gRow);

  div.appendChild(buildMsgSection(pin, savePins, () => refreshPopup(pin)));
  const ph = buildPhotoSection(pin, savePins, () => refreshPopup(pin));
  if (ph) div.appendChild(ph);

  const actions = el('div', 'pin-actions');
  // lock/unlock first: pins sit locked once placed; unlock to drag a new spot (amber = loose)
  if (pinMovable(pin) && !pin.isLoc) {
    const unlocked = pinUnlocked(pin);
    actions.appendChild(iconBtn(unlocked ? 'unlock' : 'lock', unlocked ? 'Unlocked' : 'Locked',
      'xt-lockbtn' + (unlocked ? ' xt-unlocked' : ''), () => {
        pin.lock = pin.lock === false;   // toggle (locked === pin.lock !== false)
        touch(pin); savePins();
        refreshPinLock(pin);
        refreshPopup(pin);
        toast(pin.lock ? 'Pin locked in place' : 'Pin unlocked - drag it to a new spot');
      }));
  }
  if (window.Compass) {
    actions.appendChild(iconBtn('map', 'Compass', pin.isLoc ? 'xt-accent' : '', () => {
      if (typeof requestIosCompassPermission === 'function') requestIosCompassPermission();
      map.closePopup();
      Compass.setTarget(pin.lat, pin.lng, pin.isLoc ? (pin.owner || pin.name) : (pin.ev ? pin.ev.title : pin.name), pin.uid);
      openCompass();
    }));
  }
  actions.appendChild(iconBtn('share', 'Share', pin.isLoc ? '' : 'xt-accent', () => openShare({ pins: [pin] })));
  if (!pin.src) actions.appendChild(iconBtn('flag', pin.ev ? 'Edit event' : 'Make event', '', () => openEventEditor(pin)));
  actions.appendChild(iconBtn('camera', 'Photo', '', () => pickPhotos(pin, savePins, () => refreshPopup(pin))));
  actions.appendChild(iconBtn('trash', 'Delete', 'del', () => {
    if ((pin.msgs.length || pin.photos.length || pin.ev) && !window.confirm('Delete "' + pin.name + '"?')) return;
    removePin(pin.id);
  }));
  div.appendChild(actions);
  return div;
}

/** Collapsible emoji icon picker (category tabs + search). */
function buildIconPicker(pin, onPick) {
  const wrap = el('div');
  const iRow = sectionRow('ICON');
  const curBtn = el('button', 'tk-iconbtn', pin.icon || '\u2715');
  if (!pin.icon) curBtn.style.fontSize = '13px';
  const pickBtn = el('button', 'tk-iconbtn xt-wide', 'Change\u25be');
  iRow.append(curBtn, pickBtn);
  wrap.appendChild(iRow);

  const picker = el('div', 'tk-row xt-picker');
  picker.style.display = 'none';
  const box = el('div', 'xt-picker-box');
  const search = el('input', 'icon-search');
  search.placeholder = 'Search icons (deer, truck, camp...)';
  const catRow = el('div', 'tk-row xt-cats');
  const grid = el('div', 'icon-grid');
  let curCat = ICON_CATS[0];
  const catBtns = {};
  const paintCats = () => ICON_CATS.forEach(c => catBtns[c].classList.toggle('sel', c === curCat));
  ICON_CATS.forEach(c => {
    const b = el('button', 'tk-iconbtn xt-cat', c);
    b.addEventListener('click', () => { curCat = c; search.value = ''; paintGrid(); paintCats(); });
    catBtns[c] = b;
    catRow.appendChild(b);
  });
  function paintGrid() {
    grid.textContent = '';
    const q = search.value.trim().toLowerCase();
    const list = q ? ICON_LIST.filter(em => (ICON_WORDS[em] || '').includes(q) || em === q) : ICON_CATALOG[curCat].map(x => x[0]);
    if (!list.length) { grid.appendChild(el('div', 'icon-empty', 'No icon matches "' + search.value.trim() + '"')); return; }
    list.forEach(em => {
      const b = el('button', pin.icon === em ? 'sel' : '', em);
      b.title = (ICON_WORDS[em] || '').split(' ')[0];
      b.addEventListener('click', () => { pin.icon = em; onPick(); });
      grid.appendChild(b);
    });
  }
  search.addEventListener('input', paintGrid);
  const none = el('button', 'tk-iconbtn icon-none xt-wide', 'None \u2715');
  none.addEventListener('click', () => { pin.icon = ''; onPick(); });
  catRow.appendChild(none);
  paintGrid(); paintCats();
  box.append(catRow, search, grid);
  picker.appendChild(box);
  wrap.appendChild(picker);
  pickBtn.addEventListener('click', () => { picker.style.display = picker.style.display === 'none' ? 'flex' : 'none'; });
  return wrap;
}

function clearAllPins() {
  const mine = pins.filter(p => !p.src);
  if (!mine.length) { toast('No pins of yours to clear'); return; }
  if (!window.confirm('Remove all ' + plural(mine.length, 'pin') + ' you made (photos, messages, events and route notes too)?\nPins friends shared with you stay - remove those in Layers.')) return;
  mine.forEach(p => { if (p.ev) cancelEventReminders(p); if (p.shared || p.global || Settings.gdGroup) rememberDeleted(p.uid); removePinMarker(p.id); });
  pins = pins.filter(p => p.src);
  routeData.legs = [];
  saveRoute();
  savePins();
  drawRoute();
}
