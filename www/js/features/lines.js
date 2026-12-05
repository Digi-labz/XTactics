// XTactics - drawn lines / areas (point to point) and draw mode.
// Line: {id, uid, name, color, closed, pts:[{lat,lng}], owner, ownerId, ts, upd, src?, photos[], msgs[]}
'use strict';

const LINE_COLORS = [
  ['Lime', '#8fd14f'], ['Cyan', '#38bdf8'], ['Amber', '#facc15'],
  ['Red', '#ef4444'], ['Purple', '#a855f7'], ['White', '#e6edf3']
];

let lines = [];
let nextLineId = 1;
function loadLines() {
  lines = Store.get(KEYS.lines, []);
  if (!Array.isArray(lines)) lines = [];
  lines = lines.filter(l => l && Array.isArray(l.pts) && l.pts.length >= 2);
  nextLineId = lines.reduce((m, l) => Math.max(m, l.id || 0), 0) + 1;
  lines.forEach(normalizeLine);
}
function normalizeLine(l) {
  l.id = l.id || nextLineId++;
  l.uid = l.uid || uid('L');
  l.name = l.name || 'Line ' + l.id;
  l.color = l.color || LINE_COLORS[0][1];
  l.owner = l.owner || 'Unknown';
  if (l.ts === undefined) l.ts = null;
  l.upd = l.upd || l.ts || 0;
  l.closed = !!l.closed;
  l.photos = Array.isArray(l.photos) ? l.photos : [];
  l.msgs = Array.isArray(l.msgs) ? l.msgs : [];
  l.showLabel = l.showLabel !== false;
  return l;
}

const lineLayer = L.layerGroup().addTo(map);
const lineObjs = new Map();   // id -> {parts:[], shape}
const drawLayer = L.layerGroup().addTo(map);

let drawMode = null;  // {line, isNew, pts:[], closed, ghost}
function isDrawing() { return !!drawMode; }

function saveLines() {
  if (Store.set(KEYS.lines, lines)) { if (typeof Sync !== 'undefined') Sync.queuePush(); return true; }
  window.alert('Phone storage is full - that change could not be saved on this line.');
  return false;
}

function lineLength(l) {
  let d = 0;
  for (let i = 1; i < l.pts.length; i++) d += haversineMi(l.pts[i - 1], l.pts[i]);
  if (l.closed && l.pts.length > 2) d += haversineMi(l.pts[l.pts.length - 1], l.pts[0]);
  return d;
}

function lineMid(l) {
  const pts = l.pts;
  if (pts.length === 1) return { lat: pts[0].lat, lng: pts[0].lng };
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) { const d = haversineMi(pts[i - 1], pts[i]); segs.push(d); total += d; }
  let half = total / 2;
  for (let i = 0; i < segs.length; i++) {
    if (half <= segs[i]) {
      const f = segs[i] > 0 ? half / segs[i] : 0;
      return {
        lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * f,
        lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * f
      };
    }
    half -= segs[i];
  }
  return pts[pts.length - 1];
}

function lineLabelIcon(l) {
  let html = esc(l.name || 'Line');
  if (View.tags) {
    const t = pinTagText(l);
    if (t) html += '<span class="tk-tag">' + esc(t) + '</span>';
  }
  return L.divIcon({ className: 'tk-line-label-wrap', html: '<span class="tk-label">' + html + '</span>', iconSize: null });
}

function destroyLine(id) {
  const o = lineObjs.get(id);
  if (!o) return;
  o.parts.forEach(x => lineLayer.removeLayer(x));
  lineObjs.delete(id);
}

function renderLine(l) {
  destroyLine(l.id);   // (was destroyLine(l) - left stale copies on the map after recolor/rename)
  if (!itemVisible(l)) return;
  const latlngs = l.pts.map(p => [p.lat, p.lng]);
  const base = { color: l.color, weight: 4, opacity: 0.95, lineJoin: 'round' };
  const shape = l.closed
    ? L.polygon(latlngs, Object.assign({}, base, { fillColor: l.color, fillOpacity: 0.16 }))
    : L.polyline(latlngs, base);
  shape.bindPopup(() => linePopupHtml(l), POPUP_OPTS);
  shape.addTo(lineLayer);
  const parts = [shape];
  l.pts.forEach(p => {
    const v = L.circleMarker([p.lat, p.lng], {
      radius: 5, color: '#0b1118', weight: 2, fillColor: l.color, fillOpacity: 1
    });
    v.bindPopup(() => linePopupHtml(l), POPUP_OPTS);
    v.addTo(lineLayer);
    parts.push(v);
  });
  const mid = lineMid(l);
  const label = L.marker([mid.lat, mid.lng], {
    icon: lineLabelIcon(l), interactive: false, keyboard: false
  }).addTo(lineLayer);
  parts.push(label);
  lineObjs.set(l.id, { parts: parts, shape: shape });
}

function refreshLinePopup(l) {
  const o = lineObjs.get(l.id);
  if (o && o.shape.isPopupOpen && o.shape.isPopupOpen()) o.shape.setPopupContent(linePopupHtml(l));
}

function linePopupHtml(l) {
  const div = document.createElement('div');
  div.className = 'pin-pop';

  const nameInp = document.createElement('input');
  nameInp.className = 'pin-name-input';
  nameInp.placeholder = 'Name this line';
  nameInp.value = l.name;
  nameInp.addEventListener('change', () => {
    l.name = nameInp.value.trim() || 'Line ' + l.id;
    touch(l);
    saveLines();
    renderLine(l);
  });
  div.appendChild(nameInp);

  const own = document.createElement('div');
  own.className = 'pin-owner';
  own.textContent = (pinTagText(l) || 'Unattributed') + (isMine(l) ? ' (you)' : '');
  if (isMine(l)) own.classList.add('mine');
  div.appendChild(own);

  const stats = document.createElement('div');
  stats.className = 'line-stats';
  stats.textContent = fmtDist(lineLength(l)) + ' \u00b7 ' + l.pts.length + ' pt' + (l.pts.length === 1 ? '' : 's') + (l.closed ? ' \u00b7 closed' : '');
  div.appendChild(stats);

  const cRow = document.createElement('div');
  cRow.className = 'tk-row';
  const cLbl = document.createElement('span');
  cLbl.className = 'tk-lbl';
  cLbl.textContent = 'COLOR';
  cRow.appendChild(cLbl);
  LINE_COLORS.forEach(([cname, chex]) => {
    const sw = document.createElement('button');
    sw.className = 'tk-swatch' + (l.color === chex ? ' sel' : '');
    sw.style.background = chex;
    sw.title = cname;
    sw.addEventListener('click', () => {
      l.color = chex;
      touch(l);
      saveLines();
      renderLine(l);
      refreshLinePopup(l);
    });
    cRow.appendChild(sw);
  });
  const closeSw = document.createElement('button');
  closeSw.className = 'tk-iconbtn';
  closeSw.style.width = 'auto';
  closeSw.style.padding = '0 10px';
  closeSw.style.fontSize = '11px';
  closeSw.textContent = l.closed ? 'Open' : 'Close';
  closeSw.title = 'Close this line into a shape';
  closeSw.addEventListener('click', () => {
    l.closed = !l.closed;
    touch(l);
    saveLines();
    renderLine(l);
    refreshLinePopup(l);
  });
  cRow.appendChild(closeSw);
  div.appendChild(cRow);

  div.appendChild(buildMsgSection(l, saveLines, () => refreshLinePopup(l)));

  const ph = buildPhotoSection(l, saveLines, () => refreshLinePopup(l));
  if (ph) div.appendChild(ph);

  const actions = document.createElement('div');
  actions.className = 'pin-actions';

  const addP = document.createElement('button');
  addP.innerHTML = TK_ICON.camera + '<span>Add photo</span>';
  addP.addEventListener('click', () => pickPhotos(l, saveLines, () => refreshLinePopup(l)));

  const ext = document.createElement('button');
  ext.innerHTML = TK_ICON.extend + '<span>Extend</span>';
  ext.title = 'Keep adding points to this line';
  ext.addEventListener('click', () => { map.closePopup(); startDraw(l); });

  const del = document.createElement('button');
  del.className = 'del';
  del.innerHTML = TK_ICON.trash + '<span>Delete</span>';
  del.addEventListener('click', () => {
    if (!window.confirm('Delete "' + l.name + '" and its photos/messages?')) return;
    lines = lines.filter(x => x !== l);
    if (isMine(l) && (l.shared || Settings.gdGroup)) rememberDeleted(l.uid);
    destroyLine(l.id);
    saveLines();
    map.closePopup();
  });

  actions.appendChild(iconBtn('share', 'Share', 'xt-accent', () => openShare({ lines: [l] })));
  actions.appendChild(addP);
  if (!l.src) actions.appendChild(ext);
  actions.appendChild(del);
  div.appendChild(actions);
  return div;
}

// ---- draw mode UI
const drawBar = document.getElementById('draw-bar');
const drawText = document.getElementById('draw-text');
const drawBtnEl = document.getElementById('draw-btn');

function setDrawText() {
  if (!drawMode) return;
  const n = drawMode.pts.length;
  let t = n + ' pt' + (n === 1 ? '' : 's');
  if (n >= 2) t += ' \u00b7 ' + fmtDist(lineLength({ pts: drawMode.pts, closed: drawMode.closed }));
  if (drawMode.line) t += ' \u00b7 extending "' + drawMode.line.name + '"';
  else if (!n) t = 'Tap the map to start the line';
  drawText.textContent = t;
}

function renderPreview() {
  drawLayer.clearLayers();
  const pts = drawMode.pts;
  if (!pts.length) return;
  const latlngs = pts.map(p => [p.lat, p.lng]);
  if (drawMode.closed && latlngs.length > 2) {
    L.polygon(latlngs, { color: '#8fd14f', weight: 4, opacity: 1, fillColor: '#8fd14f', fillOpacity: 0.12, interactive: false }).addTo(drawLayer);
  } else if (latlngs.length >= 2) {
    L.polyline(latlngs, { color: '#8fd14f', weight: 4, opacity: 1, dashArray: '2 8', interactive: false }).addTo(drawLayer);
  }
  if (drawMode.ghost && latlngs.length >= 1) {
    const last = latlngs[latlngs.length - 1];
    L.polyline([last, [drawMode.ghost.lat, drawMode.ghost.lng]], {
      color: '#8fd14f', weight: 2, opacity: 0.7, dashArray: '4 6', interactive: false
    }).addTo(drawLayer);
  }
  latlngs.forEach((p, i) => {
    L.circleMarker(p, {
      radius: i === 0 ? 6 : 5, color: '#0b1118', weight: 2,
      fillColor: i === 0 ? '#facc15' : '#8fd14f', fillOpacity: 1, interactive: false
    }).addTo(drawLayer);
  });
}

function startDraw(existing) {
  if (drawMode) return;
  map.closePopup();
  drawMode = {
    line: existing || null,
    isNew: !existing,
    pts: existing ? existing.pts.slice() : [],
    closed: existing ? !!existing.closed : false,
    ghost: null
  };
  map.dragging.disable();   // drags belong to the line (swipe drawing), not the map
  document.body.classList.add('tk-drawing');
  drawBar.classList.remove('hidden');
  drawBtnEl.classList.add('on');
  map.getContainer().style.cursor = 'crosshair';
  renderPreview();
  setDrawText();
  toast(existing ? 'Tap the map to add points to this line' : 'Draw mode: tap the map for each corner');
}

function endDraw() {
  drawMode = null;
  drawLayer.clearLayers();
  map.dragging.enable();
  document.body.classList.remove('tk-drawing');
  drawBar.classList.add('hidden');
  drawBtnEl.classList.remove('on');
  map.getContainer().style.cursor = '';
}

function cancelDraw() {
  if (!drawMode) return;
  const had = drawMode.line ? drawMode.line.name : '';
  endDraw();
  toast(had ? '"' + had + '" unchanged' : 'Draw cancelled');
}

function finishDraw(closeIt) {
  if (!drawMode) return;
  if (drawMode.pts.length < 2) { toast('Add at least 2 points first'); return; }
  if (closeIt) drawMode.closed = drawMode.pts.length > 2;
  const l = drawMode.line;
  if (l) {
    l.pts = drawMode.pts.slice();
    l.closed = drawMode.closed && l.pts.length > 2;
    touch(l);
    saveLines();
    renderLine(l);
    const nm = l.name;
    endDraw();
    sfx('done');
    toast('"' + nm + '" updated \u00b7 ' + fmtDist(lineLength(l)));
  } else {
    const nl = Object.assign({
      id: nextLineId++,
      uid: uid('L'),
      name: 'Line ' + (nextLineId - 1),
      color: LINE_COLORS[0][1],
      closed: drawMode.closed && drawMode.pts.length > 2,
      pts: drawMode.pts.slice(),
      photos: [],
      msgs: []
    }, ownerStamp());
    lines.push(nl);
    saveLines();
    renderLine(nl);
    endDraw();
    sfx('done');
    toast('Saved "' + nl.name + '" \u00b7 ' + fmtDist(lineLength(nl)) + '. Tap it to name it, add photos/messages.');
  }
}

function addVertex(latlng) {
  const pts = drawMode.pts;
  const last = pts[pts.length - 1];
  if (last && haversineMi(last, latlng) * 1609.34 < 1) return;  // double tap
  pts.push({ lat: latlng.lat, lng: latlng.lng });
  sfx('vertex');
  renderPreview();
  setDrawText();
}

// ---- swipe drawing: drag a finger across the map while in draw mode and the
// path is sampled into vertices (circle an area to highlight it). Panning is
// disabled while drawing so the drag belongs to the line, not the map.
function initSwipeDraw() {
  const cont = map.getContainer();
  let sw = null;   // {id, px, py, last, moved}

  cont.addEventListener('pointerdown', e => {
    if (!isDrawing()) return;
    if (e.pointerType === 'mouse') return;   // mouse keeps tap-to-vertex + ghost line
    // only touches that land on the map itself (tiles/overlay), not popups, vertices or bars
    const tgt = e.target;
    const onMap = (tgt === cont) || (tgt.classList && tgt.classList.contains('leaflet-tile')) ||
      (tgt.classList && tgt.classList.contains('leaflet-map-pane')) ||
      (tgt.classList && tgt.classList.contains('leaflet-overlay-pane'));
    if (!onMap) return;
    sw = { id: e.pointerId, px: e.clientX, py: e.clientY, last: null, moved: 0 };
  });
  const onMove = e => {
    if (!sw || e.pointerId !== sw.id) return;
    sw.moved += Math.abs(e.clientX - sw.px) + Math.abs(e.clientY - sw.py);
    sw.px = e.clientX; sw.py = e.clientY;
    if (sw.moved < 14) return;               // still a possible tap
    const ll = map.mouseEventToCoords(e);
    if (!ll) return;
    if (!sw.last) sw.last = { lat: ll[0], lng: ll[1] };
    if (haversineMi(sw.last, { lat: ll[0], lng: ll[1] }) * 1609.34 < 4) return;  // ~4 m apart
    sw.last = { lat: ll[0], lng: ll[1] };
    drawMode.pts.push({ lat: ll[0], lng: ll[1] });
    renderPreview();
    setDrawText();
  };
  const onUp = e => {
    if (!sw || e.pointerId !== sw.id) return;
    if (sw.moved >= 14) {
      drawMode.suppressClick = true;         // don't also drop a vertex on the click
      if (drawMode.pts.length > 2 && !drawMode.closed) drawMode.closed = true;  // circled it
      sfx('vertex');
      renderPreview();
      setDrawText();
    }
    sw = null;
    if (isDrawing()) map.dragging.disable(); // keep panning off between swipes
  };
  cont.addEventListener('pointermove', onMove);
  cont.addEventListener('pointerup', onUp);
  cont.addEventListener('pointercancel', onUp);
}

function initLines() {
document.getElementById('draw-undo').addEventListener('click', () => {
  if (!drawMode || !drawMode.pts.length) return;
  drawMode.pts.pop();
  renderPreview();
  setDrawText();
});
document.getElementById('draw-close').addEventListener('click', () => finishDraw(true));
document.getElementById('draw-done').addEventListener('click', () => finishDraw(false));
document.getElementById('draw-cancel').addEventListener('click', cancelDraw);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && isDrawing()) cancelDraw();
});

map.on('mousemove', (e) => {
  if (!isDrawing()) return;
  const oe = e.originalEvent;
  if (oe && oe.pointerType === 'touch') return;
  drawMode.ghost = { lat: e.latlng.lat, lng: e.latlng.lng };
  renderPreview();
});
drawBtnEl.addEventListener('click', () => { if (isDrawing()) cancelDraw(); else startDraw(null); });
initSwipeDraw();
}

function renderAllLines() {
  Array.from(lineObjs.keys()).forEach(destroyLine);
  lines.forEach(renderLine);
}
