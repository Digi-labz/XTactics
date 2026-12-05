// XTactics - freehand PEN tool (v1.1.4).
// Separate from "Draw": Draw places a point per tap (corners), the Pen lets you drag your
// finger across the map and records the path as one line. A stroke is stored as a normal
// Line (with freehand:true), so popups, colours, photos/messages, sharing and group sync
// all work unchanged.
'use strict';

const PEN_MIN_PX = 4;        // ignore pointer moves smaller than this (screen px)
const PEN_MIN_M = 1.2;       // ...and smaller than this on the ground (keeps strokes honest)
const PEN_MAX_PTS = 600;     // hard cap while the finger keeps moving (very long drags)
const PEN_EPS_M = 4;         // Douglas-Peucker tolerance: how straight the saved line may be

let penMode = false;
let penStroke = null;        // {pts:[], preview} while the finger/mouse is down
let penSession = [];         // ids of lines made in this pen session (for Undo)
let penStrokeCount = 0;

const PEN_SURFACE = document.getElementById('pen-surface');
const penBar = document.getElementById('pen-bar');
const penText = document.getElementById('pen-text');
const penBtnEl = document.getElementById('pen-btn');

function penActive() { return penMode; }

function setPenText(t) { if (penText) penText.textContent = t; }

// ---------------------------------------------------------------- geometry helpers
/** lat/lng -> planar-ish points (x scaled by cos(lat)) so straight-line distance means metres. */
function penFlat(pts, cosLat) {
  return pts.map(p => ({ x: p.lng * cosLat, y: p.lat, lat: p.lat, lng: p.lng }));
}

/** Douglas-Peucker: throw away points that don't change the shape (keeps share codes small). */
function penRdp(flat, eps) {
  if (flat.length < 3) return flat;
  const keep = new Uint8Array(flat.length);
  keep[0] = keep[flat.length - 1] = 1;
  const stack = [[0, flat.length - 1]];
  while (stack.length) {
    const seg = stack.pop();
    const a = flat[seg[0]], b = flat[seg[1]];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let worst = 0, wi = -1;
    for (let i = seg[0] + 1; i < seg[1]; i++) {
      const p = flat[i];
      const d = len === 0
        ? Math.hypot(p.x - a.x, p.y - a.y)
        : Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len;
      if (d > worst) { worst = d; wi = i; }
    }
    if (worst > eps && wi > 0) {
      keep[wi] = 1;
      stack.push([seg[0], wi], [wi, seg[1]]);
    }
  }
  return flat.filter((p, i) => keep[i]);
}

// ---------------------------------------------------------------- begin / end a stroke
function penPointerLL(e) {
  const pt = map.mouseEventToContainerPoint(e);
  return map.containerPointToLatLng(pt);
}

function penStart(e) {
  if (!penMode) return;
  if (penStroke) penEnd();                      // safety: an up event we missed
  const ll = penPointerLL(e);
  penStroke = {
    pts: [{ lat: ll.lat, lng: ll.lng }],
    last: { lat: ll.lat, lng: ll.lng },
    px: e.clientX, py: e.clientY,
    preview: L.polyline([[ll.lat, ll.lng]], {
      color: '#38bdf8', weight: 4, opacity: 1, interactive: false, dashArray: '1 7'
    }).addTo(drawLayer)
  };
  setPenText('drawing...');
}

function penMove(e) {
  if (!penMode || !penStroke) return;
  const s = penStroke;
  if (Math.abs(e.clientX - s.px) + Math.abs(e.clientY - s.py) < PEN_MIN_PX) return;
  const ll = penPointerLL(e);
  if (haversineMi(s.last, { lat: ll.lat, lng: ll.lng }) * 1609.34 < PEN_MIN_M) return;
  s.px = e.clientX; s.py = e.clientY;
  s.last = { lat: ll.lat, lng: ll.lng };
  s.pts.push({ lat: ll.lat, lng: ll.lng });
  if (s.pts.length > PEN_MAX_PTS) s.pts.shift();
  s.preview.setLatLngs(s.pts.map(p => [p.lat, p.lng]));
  setPenText(s.pts.length + ' pts \u00b7 ' + fmtDist(lineLength({ pts: s.pts, closed: false })));
}

function penEnd() {
  const s = penStroke;
  penStroke = null;
  if (!s) return;
  drawLayer.removeLayer(s.preview);
  if (s.pts.length < 2) { setPenText('drag to draw'); return; }   // a tap, not a stroke

  // thin the stroke, then close it if he came back near where he started (circled an area)
  const cosLat = Math.cos(s.pts[0].lat * Math.PI / 180) || 1;
  const eps = PEN_EPS_M / 111320;
  let pts = penRdp(penFlat(s.pts, cosLat), eps).map(p => ({ lat: p.lat, lng: p.lng }));
  if (pts.length < 2) pts = [s.pts[0], s.pts[s.pts.length - 1]];

  let d = 0;
  for (let i = 1; i < pts.length; i++) d += haversineMi(pts[i - 1], pts[i]);
  const gap = haversineMi(pts[0], pts[pts.length - 1]);
  const closed = pts.length > 5 && d > 0 && gap < d * 0.12;

  penStrokeCount++;
  const nl = Object.assign({
    id: nextLineId++,
    uid: uid('L'),
    name: 'Freehand ' + penStrokeCount,
    color: '#38bdf8',
    freehand: true,
    closed: closed,
    pts: pts,
    photos: [],
    msgs: []
  }, ownerStamp());
  lines.push(nl);
  saveLines();
  renderLine(nl);
  penSession.push(nl.id);
  sfx('done');
  toast('"' + nl.name + '" \u00b7 ' + fmtDist(d) + (closed ? ' (closed shape)' : '') +
    '. Tap it to name, colour or delete.');
  setPenText('drag to draw');
}

// ---------------------------------------------------------------- tool on/off
function startPen() {
  if (penMode) return;
  if (isDrawing()) { toast('Finish your line first (Done)'); return; }
  // the pen sheet swallows map taps, so give up anything else waiting for one
  if (window.Compass && Compass.pickMode) Compass.exitPick();
  penMode = true;
  penSession = [];
  document.body.classList.add('tk-pen');
  PEN_SURFACE.classList.remove('hidden');
  penBar.classList.remove('hidden');
  penBtnEl.classList.add('on');
  setPenText('drag to draw');
  toast('Pen: drag your finger across the map to draw a line. Tap Done to stop.');
}

function stopPen() {
  if (!penMode) return;
  penEnd();                                   // don't lose a stroke in progress
  penMode = false;
  document.body.classList.remove('tk-pen');
  PEN_SURFACE.classList.add('hidden');
  penBar.classList.add('hidden');
  penBtnEl.classList.remove('on');
  drawLayer.clearLayers();
  toast(penSession.length ? plural(penSession.length, 'line') + ' saved' : 'Pen off');
}

function penUndo() {
  if (penStroke) {                            // mid-stroke: throw this one away
    drawLayer.removeLayer(penStroke.preview);
    penStroke = null;
    setPenText('drag to draw');
    return;
  }
  const id = penSession.pop();
  if (id === undefined) { toast('Nothing to undo'); return; }
  const i = lines.findIndex(l => l.id === id);
  if (i >= 0) {
    const l = lines[i];
    lines.splice(i, 1);
    destroyLine(id);
    saveLines();
    toast('Removed "' + l.name + '"');
  }
}

function initPen() {
  penBtnEl.addEventListener('click', () => { if (penMode) stopPen(); else startPen(); });
  $('pen-undo').addEventListener('click', penUndo);
  $('pen-cancel').addEventListener('click', stopPen);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && penMode) stopPen(); });

  // The surface is a transparent sheet over the map: it swallows every pointer event, so
  // Leaflet never pans or zooms while you draw. Pointer capture keeps the stroke alive even
  // if the finger slides over a popup or the rail.
  PEN_SURFACE.addEventListener('pointerdown', e => {
    if (!penMode) return;
    e.preventDefault();
    if (PEN_SURFACE.setPointerCapture && e.pointerId != null) {
      try { PEN_SURFACE.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    }
    penStart(e);
  });
  PEN_SURFACE.addEventListener('pointermove', e => { e.preventDefault(); penMove(e); });
  PEN_SURFACE.addEventListener('pointerup', e => { e.preventDefault(); penEnd(); });
  PEN_SURFACE.addEventListener('pointercancel', () => { if (penStroke) { drawLayer.removeLayer(penStroke.preview); penStroke = null; setPenText('drag to draw'); } });
}
