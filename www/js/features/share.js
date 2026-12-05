// XTactics - sharing in LINKS mode (default, no server).
//
// What you share is packed into a token:  XT1z<base64url(deflate-raw(JSON))>
// (XT1j = uncompressed fallback). The token rides in a link
//     xtactics://o?d=<token>            (opens the app directly)
//     <Settings.linkHost>#<token>       (optional https page, see web-link/)
// sent with the Android share sheet / SMS / QR. Opening it in XTactics (deep link,
// "Share -> XTactics" from another app, or Menu > Paste link) imports the items into
// a layer named after the sender. Photos are not put in links (too big) - use Export file.
'use strict';

const TOKEN_RE = /XT1[zj][A-Za-z0-9_-]{8,}/;
const QR_MAX = 2300;        // longest link we try to put in a QR code (byte mode, ECC L)
const LINK_WARN = 6000;     // beyond this some messengers truncate links

// ---------------------------------------------------------------- codec
function b64urlEncode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function pipeBytes(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

async function encodeToken(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream !== 'undefined') {
    try { return 'XT1z' + b64urlEncode(await pipeBytes(raw, new CompressionStream('deflate-raw'))); } catch (e) { /* fall through */ }
  }
  return 'XT1j' + b64urlEncode(raw);
}

async function decodeToken(tok) {
  const m = String(tok || '').match(TOKEN_RE);
  if (!m) throw new Error('No XTactics code found');
  const kind = m[0][3], body = b64urlDecode(m[0].slice(4));
  const bytes = kind === 'z' ? await pipeBytes(body, new DecompressionStream('deflate-raw')) : body;
  const obj = JSON.parse(new TextDecoder().decode(bytes));
  if (!obj || obj.v !== 1) throw new Error('Unsupported XTactics code');
  return obj;
}

function makeLink(token) {
  const host = (Settings.linkHost || '').trim();
  return host ? host.replace(/#.*$/, '') + '#' + token : 'xtactics://o?d=' + token;
}

// ---------------------------------------------------------------- compact item format
const r6 = x => Math.round(x * 1e6) / 1e6;
const r5 = x => Math.round(x * 1e5) / 1e5;

function packMsgs(msgs) { return (msgs || []).slice(-20).map(m => [m.t, m.text, m.by || '']); }
function unpackMsgs(a) { return Array.isArray(a) ? a.filter(Array.isArray).map(m => ({ t: +m[0] || 0, text: String(m[1] || ''), by: String(m[2] || '') })) : []; }

function packPin(p) {
  const o = { u: p.uid, a: r6(p.lat), o: r6(p.lng), n: p.name, c: p.color, s: p.shape, t: p.ts || 0, d: p.upd || 0,
    w: p.owner, wi: p.ownerId || '' };
  if (p.icon) o.i = p.icon;
  if (p.global) o.g = 1;
  o.k = p.lock === false ? 0 : 1;   // position lock travels with the pin
  if (p.msgs && p.msgs.length) o.m = packMsgs(p.msgs);
  if (p.ev) o.e = { ti: p.ev.title, de: p.ev.details || '', at: p.ev.at, r: p.ev.resp || {} };
  return o;
}
function unpackPin(o) {
  if (!o || typeof o.a !== 'number' || typeof o.o !== 'number' || !o.u) return null;
  const p = { uid: String(o.u), lat: o.a, lng: o.o, name: String(o.n || 'Pin'), color: o.c, shape: o.s, icon: o.i || '',
    ts: o.t || null, upd: o.d || 0, owner: String(o.w || ''), ownerId: String(o.wi || ''), global: !!o.g,
    lock: o.k === 0 ? false : true,
    msgs: unpackMsgs(o.m), photos: [] };
  if (o.e) p.ev = { title: String(o.e.ti || p.name), details: String(o.e.de || ''), at: +o.e.at || null, resp: (o.e.r && typeof o.e.r === 'object') ? o.e.r : {} };
  return p;
}
function packLine(l) {
  const o = { u: l.uid, n: l.name, c: l.color, p: l.pts.map(q => [r5(q.lat), r5(q.lng)]), t: l.ts || 0, d: l.upd || 0, w: l.owner, wi: l.ownerId || '' };
  if (l.closed) o.x = 1;
  if (l.msgs && l.msgs.length) o.m = packMsgs(l.msgs);
  return o;
}
function unpackLine(o) {
  if (!o || !o.u || !Array.isArray(o.p) || o.p.length < 2) return null;
  return { uid: String(o.u), name: String(o.n || 'Line'), color: o.c, closed: !!o.x, pts: o.p.map(q => ({ lat: +q[0], lng: +q[1] })),
    ts: o.t || null, upd: o.d || 0, owner: String(o.w || ''), ownerId: String(o.wi || ''), msgs: unpackMsgs(o.m), photos: [] };
}
// Douglas-Peucker polyline thinning in meters (preserves corners accurately unlike fixed stride)
function simplifyTrackPts(pts, maxPts) {
  if (pts.length <= maxPts) return pts;
  const toXY = p => ({ x: p.lng * 111320 * Math.cos(pts[0].lat * Math.PI / 180), y: p.lat * 110540 });
  const xy = pts.map(toXY);
  function dp(tol) {
    const keep = new Uint8Array(pts.length);
    keep[0] = 1; keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let maxD = -1, idx = -1;
      const ax = xy[a].x, ay = xy[a].y, dx = xy[b].x - ax, dy = xy[b].y - ay;
      const len2 = dx * dx + dy * dy;
      for (let i = a + 1; i < b; i++) {
        let t = len2 > 0 ? ((xy[i].x - ax) * dx + (xy[i].y - ay) * dy) / len2 : 0;
        t = Math.max(0, Math.min(1, t));
        const px = ax + t * dx - xy[i].x, py = ay + t * dy - xy[i].y;
        const d = Math.hypot(px, py);
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tol && idx !== -1) {
        keep[idx] = 1;
        stack.push([a, idx], [idx, b]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  }
  let tol = 2, out = dp(tol);
  while (out.length > maxPts && tol < 80) { tol *= 1.6; out = dp(tol); }
  return out;
}

function packTrack(t) {
  // Smart corner-preserving thinning to <= 600 points with full 6-decimal (~11 cm) accuracy
  const pts = simplifyTrackPts(t.pts, 600);
  return { u: t.uid, n: t.name, p: pts.map(q => typeof q.alt === 'number' ? [r6(q.lat), r6(q.lng), Math.round(q.alt)] : [r6(q.lat), r6(q.lng)]),
    t: t.ts || 0, d: t.upd || 0, w: t.owner, wi: t.ownerId || '' };
}
function unpackTrack(o) {
  if (!o || !o.u || !Array.isArray(o.p) || o.p.length < 2) return null;
  return { uid: String(o.u), name: String(o.n || 'Track'), pts: o.p.map(q => ({ lat: +q[0], lng: +q[1], alt: q.length > 2 ? +q[2] : null })),
    ts: o.t || null, upd: o.d || 0, owner: String(o.w || ''), ownerId: String(o.wi || ''), msgs: [], photos: [] };
}

function fromInfo() {
  const f = { i: profile.id, n: profile.username };
  if (profile.callsign) f.c = profile.callsign;
  return f;
}

/** Build a share payload from full items. */
function buildPayload(sel) {
  const pl = { v: 1, k: 'share', f: fromInfo(), at: Date.now() };
  if (sel.pins && sel.pins.length) pl.P = sel.pins.map(packPin);
  if (sel.lines && sel.lines.length) pl.L = sel.lines.map(packLine);
  if (sel.tracks && sel.tracks.length) pl.T = sel.tracks.map(packTrack);
  if (sel.loc) pl.loc = { a: r6(sel.loc.lat), o: r6(sel.loc.lng), acc: Math.round(sel.loc.acc || 0), t: sel.loc.t || Date.now() };
  if (sel.focus) pl.fx = sel.focus;
  const tomb = Store.get(KEYS.tomb, []);
  if (tomb.length && !sel.noTomb) pl.del = tomb.slice(-30);
  return pl;
}

/** Payload -> full-format bundle for mergeIncoming(). */
function payloadToBundle(pl) {
  return {
    from: pl.f && pl.f.i ? { id: String(pl.f.i), name: String(pl.f.n || 'Unknown'), callsign: String(pl.f.c || ''), sb: pl.f.sb || '' } : null,
    pins: (pl.P || []).map(unpackPin).filter(Boolean),
    lines: (pl.L || []).map(unpackLine).filter(Boolean),
    tracks: (pl.T || []).map(unpackTrack).filter(Boolean),
    loc: pl.loc && typeof pl.loc.a === 'number' ? { lat: pl.loc.a, lng: pl.loc.o, acc: pl.loc.acc, t: pl.loc.t } : null,
    del: Array.isArray(pl.del) ? pl.del.map(String) : [],
    focus: pl.fx || null,
    at: pl.at || Date.now()
  };
}

// ---------------------------------------------------------------- merge (receive side)
function mergeMsgs(local, incoming) {
  const key = m => m.t + '|' + m.text;
  const seen = new Set(local.map(key));
  incoming.forEach(m => { if (!seen.has(key(m))) { local.push(m); seen.add(key(m)); } });
  return local;
}

/**
 * Add/update items from someone else. Rules:
 *  - never touches items that are mine (my own data echoing back is skipped)
 *  - new uid -> added to the owner's layer; known uid -> updated if the incoming copy is newer
 *  - del[] removes the sender's own items they deleted
 * With dry=true nothing changes; the returned counts drive the import preview.
 */
function mergeIncoming(b, dry, via) {
  const res = { newPins: 0, updPins: 0, dupPins: 0, newLines: 0, updLines: 0, newTracks: 0, updTracks: 0,
    removed: 0, loc: false, owners: new Set(), names: [], fresh: [], mineSkipped: 0 };
  const from = b.from || { id: 'anon', name: 'Unknown', callsign: '' };
  if (hasProfile() && from.id === profile.id && !b.legacy) { res.self = true; }

  // owner of an item = its ownerId, else the sender (legacy files: owner name)
  const ownerKey = it => it.ownerId || (b.legacy ? (it.owner && hasProfile() && it.owner.toLowerCase() === profile.username.toLowerCase() ? profile.id : 'u:' + (it.owner || 'unknown').toLowerCase()) : from.id);
  const isMineKey = k => hasProfile() && k === profile.id;

  function mergeKind(list, incoming, kind) {
    incoming.forEach(it => {
      const ok = ownerKey(it);
      const existing = list.find(x => x.uid === it.uid);
      if (isMineKey(ok) && !b.legacy) { res.mineSkipped++; return; }
      if (existing) {
        if (!existing.src && isMine(existing)) { res['dup' + kind] = (res['dup' + kind] || 0) + 1; return; }
        if ((it.upd || 0) <= (existing.upd || 0)) { res['dup' + kind] = (res['dup' + kind] || 0) + 1; return; }
        res['upd' + kind]++;
        if (dry) return;
        const keepMsgs = existing.msgs || [];
        const keepPhotos = (existing.photos || []).concat(it.photos || []).filter((v, i, a) => a.indexOf(v) === i);
        const keepRemind = existing.ev && it.ev ? mergeResp(existing.ev.resp, it.ev.resp) : null;
        Object.assign(existing, it, { id: existing.id, src: existing.src, via: via || existing.via });
        existing.msgs = mergeMsgs(keepMsgs, it.msgs || []);
        existing.photos = keepPhotos;
        if (keepRemind && existing.ev) existing.ev.resp = keepRemind;
        res.fresh.push(existing);
        return;
      }
      res['new' + kind]++;
      res.names.push(it.name);
      res.owners.add(it.owner || from.name);
      if (dry) return;
      const item = Object.assign({}, it, { src: isMineKey(ok) ? undefined : ok, via: via });
      if (isMineKey(ok)) { item.ownerId = profile.id; }
      if (!isMineKey(ok)) registerLayer(ok, it.owner || from.name, ok === from.id ? from.callsign : undefined);
      list.push(item);
      res.fresh.push(item);
    });
  }

  mergeKind(pins, b.pins || [], 'Pins');
  mergeKind(lines, b.lines || [], 'Lines');
  mergeKind(tracks, b.tracks || [], 'Tracks');

  // live position -> one marker per sender, replaced each time
  if (b.loc && from.id !== (profile && profile.id)) {
    res.loc = true;
    if (!dry) {
      const u = 'LOC-' + from.id;
      const name = (from.callsign || from.name) + ' @ ' + new Date(b.loc.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      let p = findPinByUid(u);
      const data = { uid: u, lat: b.loc.lat, lng: b.loc.lng, name, color: '#38bdf8', shape: 'circle', icon: '\ud83e\uddcd',
        owner: from.name, ownerId: from.id, ts: b.loc.t, upd: b.loc.t, isLoc: true, msgs: [], photos: [] };
      if (p) Object.assign(p, data); else { p = Object.assign({}, data, { src: from.id }); pins.push(p); }
      registerLayer(from.id, from.name, from.callsign);
      res.fresh.push(p);
      if (!b.focus) b.focus = u;
    }
  }

  // the sender deleted some of their items
  (b.del || []).forEach(u => {
    const hit = x => x.uid === u && x.src && x.src === from.id;
    const n = pins.filter(hit).length + lines.filter(hit).length + tracks.filter(hit).length;
    res.removed += n;
    if (dry || !n) return;
    pins.filter(hit).forEach(p => removePinMarker(p.id));
    pins = pins.filter(x => !hit(x));
    lines = lines.filter(x => !hit(x));
    tracks = tracks.filter(x => !hit(x));
  });

  if (dry) return res;

  // give new pins/lines local ids + map objects
  res.fresh.forEach(it => {
    if (pins.includes(it)) {
      normalizePin(it);
      if (!it.id) it.id = nextId++;
      repaintPin(it);
    } else if (lines.includes(it)) {
      if (!it.id) it.id = nextLineId++;
      normalizeLine(it);
    } else normalizeTrack(it);
  });
  if (from.id && layers[from.id]) layers[from.id].last = Date.now();
  saveLayers(); savePins(); saveLines(); saveTracks();
  applyVisibility();
  refreshEventTimers();
  return res;
}

function mergeResp(a, b) {
  const out = Object.assign({}, a || {});
  Object.keys(b || {}).forEach(k => { if (!out[k] || (b[k].t || 0) > (out[k].t || 0)) out[k] = b[k]; });
  return out;
}

function summaryText(r) {
  const bits = [];
  if (r.newPins) bits.push(plural(r.newPins, 'new pin'));
  if (r.updPins) bits.push(r.updPins + ' updated');
  if (r.newLines) bits.push(plural(r.newLines, 'line'));
  if (r.updLines) bits.push(plural(r.updLines, 'line update'));
  if (r.newTracks) bits.push(plural(r.newTracks, 'track'));
  if (r.updTracks) bits.push(plural(r.updTracks, 'track update'));
  if (r.loc) bits.push('live position');
  if (r.removed) bits.push(r.removed + ' removed by sender');
  const dups = (r.dupPins || 0) + (r.dupLines || 0) + (r.dupTracks || 0);
  if (dups) bits.push(dups + ' already up to date');
  return bits.join(' \u00b7 ') || 'Nothing new';
}

/** Zoom to the focused item (event links) or to everything that just arrived. */
function focusBundle(b, res) {
  if (b.focus) {
    const p = findPinByUid(b.focus);
    if (p) {
      if (p.global && !View.global) { View.global = true; saveView(); applyVisibility(); }
      if (p.src && layers[p.src] && layers[p.src].visible === false) { layers[p.src].visible = true; saveLayers(); applyVisibility(); }
      map.setView([p.lat, p.lng], 17);
      setTimeout(() => openPinPopup(p), 350);
      return;
    }
  }
  const pts = [];
  (res.fresh || []).forEach(it => {
    if (typeof it.lat === 'number') pts.push([it.lat, it.lng]);
    else if (it.pts) it.pts.forEach(q => pts.push([q.lat, q.lng]));
  });
  if (pts.length === 1) map.setView(pts[0], 16);
  else if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 17 });
}

// ---------------------------------------------------------------- receive: links, paste, QR
let pendingBundle = null;

/** Entry point for anything that might contain an XTactics code (deep link, pasted text, file) or Google Sync invite. */
async function handleIncoming(text, quiet) {
  if (text && !TOKEN_RE.test(text) && typeof Sync !== 'undefined' && Sync.parseInvite) {
    const inv = Sync.parseInvite(text);
    if (inv.url) {
      if (!hasProfile()) { toast('Create your profile first, then paste the invite again'); return false; }
      Settings.mode = 'google';
      Settings.gdUrl = inv.url;
      saveSettings();
      const ok = await Sync.start();
      if (!ok) { toast('Google Drive invite failed: ' + Sync.status, 5000); return false; }
      if (inv.group && inv.passcode) {
        const name = await Sync.joinGroup(inv.group, inv.passcode);
        toast('Joined "' + name + '" on Google Drive (tap Upload or Download when ready)');
      } else {
        toast('Connected to Google Drive sync');
      }
      if (typeof paintModeBadge === 'function') paintModeBadge();
      return true;
    }
  }
  if (!text || !TOKEN_RE.test(text)) { if (!quiet) toast('No XTactics code in that'); return false; }
  if (!hasProfile()) { toast('Create your profile first, then open the link again'); return false; }
  let pl;
  try { pl = await decodeToken(text); }
  catch (e) { toast('That XTactics link is damaged or incomplete (' + e.message + ')'); return false; }
  if (pl.k === 'resp') { applyResponsePayload(pl); return true; }
  const b = payloadToBundle(pl);
  showImportPreview(b, (b.from ? displayName(b.from.name, b.from.callsign) : 'Unknown') + ' \u00b7 ' + new Date(b.at).toLocaleString());
  return true;
}

function showImportPreview(b, title) {
  const r = mergeIncoming(b, true);
  if (r.self && !r.newPins && !r.newLines && !r.newTracks) {
    toast('That share came from you - nothing to import');
    focusBundle(b, r);
    return;
  }
  pendingBundle = b;
  $('imp-file').textContent = title;
  $('imp-summary').textContent = summaryText(r);
  $('imp-owners').textContent = r.owners.size ? 'From: ' + Array.from(r.owners).join(', ') : '';
  const list = $('imp-names');
  list.textContent = '';
  r.names.slice(0, 12).forEach(n => list.appendChild(el('div', 'imp-name', n)));
  if (r.names.length > 12) list.appendChild(el('div', 'imp-name more', '\u2026 ' + (r.names.length - 12) + ' more'));
  openModal('imp-modal');
}

function applyPendingImport() {
  const b = pendingBundle;
  pendingBundle = null;
  closeModal('imp-modal');
  if (!b) return;
  const r = mergeIncoming(b, false);
  if (typeof Sync !== 'undefined' && b.from && b.from.sb) Sync.follow(b.from.sb, b.from.id);
  focusBundle(b, r);
  toast(summaryText(r));
}

// ---------------------------------------------------------------- send: share panel
let shareSel = null;     // preset selection from a popup, or null = choose with checkboxes
let shareToken = '';

function myItems() {
  return {
    pins: pins.filter(p => !p.src && !p.isLoc && isMine(p)),
    lines: lines.filter(l => !l.src && isMine(l)),
    tracks: tracks.filter(t => !t.src && isMine(t) && t.pts.length >= 2),
    globals: pins.filter(p => p.global)
  };
}

function openShare(preset) {
  if (!hasProfile()) { openProfile(true); return; }
  closeMenu();
  map.closePopup();
  shareSel = preset || null;
  const box = $('sh-what');
  box.textContent = '';
  if (shareSel) {
    const names = [].concat(shareSel.pins || [], shareSel.lines || [], shareSel.tracks || []).map(x => x.ev ? x.ev.title : x.name);
    box.appendChild(el('div', 'xt-share-one', names.join(', ')));
  } else {
    const mi = myItems();
    const opt = (id, label, n, on) => {
      const lb = el('label', 'xt-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.id = id; cb.checked = on && n !== 0;
      if (n === 0) cb.disabled = true;
      cb.addEventListener('change', rebuildShare);
      lb.append(cb, el('span', 'xt-check-txt', label), el('span', 'ct', n == null ? '' : String(n)));
      box.appendChild(lb);
    };
    opt('sh-pins', 'My pins & events', mi.pins.filter(p => !p.global).length, true);
    opt('sh-lines', 'My lines / routes', mi.lines.length, true);
    opt('sh-tracks', 'My GPS tracks', mi.tracks.length, false);
    opt('sh-global', 'Global pins (everyone\'s)', mi.globals.length, true);
    opt('sh-loc', 'My current location', null, false);
  }
  $('sh-mode').textContent = Settings.mode === 'google'
    ? 'Google Drive sync is on: use Menu > Group & Google sync to upload/download map data with your group, or send a one-off link here.'
    : 'Links mode: your friend opens the link in XTactics and your items stay on their map under your name until they untick you in Layers.';
  $('sh-qr').textContent = '';
  openModal('share-modal');
  rebuildShare();
}

async function collectShare() {
  if (shareSel) {
    const s = Object.assign({ noTomb: true }, shareSel);
    const ev = (s.pins || []).find(p => p.ev);
    if (ev && (s.pins || []).length === 1) s.focus = ev.uid;
    return s;
  }
  const mi = myItems();
  const s = { pins: [], lines: [], tracks: [] };
  if ($('sh-pins').checked) s.pins = mi.pins.filter(p => !p.global);
  if ($('sh-global').checked) s.pins = s.pins.concat(mi.globals);
  if ($('sh-lines').checked) s.lines = mi.lines;
  if ($('sh-tracks').checked) s.tracks = mi.tracks;
  if ($('sh-loc').checked) {
    $('sh-size').textContent = 'Getting your location...';
    s.loc = await locateOnce();
    if (!s.loc) $('sh-loc').checked = false;
  }
  return s;
}

let shareBuild = 0;
async function rebuildShare() {
  const n = ++shareBuild;
  const sel = await collectShare();
  if (n !== shareBuild) return;
  const count = (sel.pins || []).length + (sel.lines || []).length + (sel.tracks || []).length + (sel.loc ? 1 : 0);
  if (!count) { shareToken = ''; $('sh-size').textContent = 'Pick something to share'; return; }
  shareToken = await encodeToken(buildPayload(sel));
  const link = makeLink(shareToken);
  $('sh-size').textContent = 'Link ' + link.length.toLocaleString() + ' chars' +
    (link.length > QR_MAX ? ' \u00b7 too big for a QR code' : ' \u00b7 QR ready') +
    (link.length > LINK_WARN ? ' \u00b7 long: share fewer items if it gets cut off' : '');
  $('sh-qr').textContent = '';
  shareLastSel = sel;
}
let shareLastSel = null;

function shareMessage(sel, link) {
  const who = displayName(profile.username, profile.callsign);
  const bits = [];
  const np = (sel.pins || []).length, nl = (sel.lines || []).length, nt = (sel.tracks || []).length;
  if (np) bits.push(plural(np, 'pin'));
  if (nl) bits.push(plural(nl, 'line'));
  if (nt) bits.push(plural(nt, 'track'));
  if (sel.loc) bits.push('my location');
  let msg = 'XTactics: ' + who + ' shared ' + bits.join(', ') + ' with you.\n';
  const one = (sel.pins || []).length === 1 && !nl && !nt ? sel.pins[0] : (sel.loc && !np && !nl && !nt ? sel.loc : null);
  if (one) msg += 'Map: ' + mapsLink(one.lat, one.lng) + '\n';
  msg += 'Open in XTactics: ' + link + '\n(If the link doesn\'t open: copy this whole message, then in XTactics tap Menu > Paste link.)';
  return msg;
}

function markShared(sel) {
  let changed = false;
  [].concat(sel.pins || [], sel.lines || [], sel.tracks || []).forEach(it => { if (isMine(it) && !it.shared) { it.shared = true; changed = true; } });
  if (changed) { savePins(); saveLines(); saveTracks(); }
}

/** Android share sheet (text); browser fallback = copy to clipboard. */
async function shareText(title, text) {
  const S = cap('Share');
  try {
    if (S) { await S.share({ title, text, dialogTitle: title }); return true; }
    if (navigator.share) { await navigator.share({ title, text }); return true; }
  } catch (e) {
    if (/cancel|abort/i.test(String(e && e.message || e))) return false;
  }
  const ok = await copyText(text);
  toast(ok ? 'Copied - paste it into a message' : 'Could not open the share sheet');
  return ok;
}

async function doShareSend() {
  if (!shareToken) return;
  const sel = shareLastSel;
  markShared(sel);
  const link = makeLink(shareToken);
  if (await shareText('Send to...', shareMessage(sel, link))) closeModal('share-modal');
}
async function doShareCopy() {
  if (!shareToken) return;
  markShared(shareLastSel);
  toast((await copyText(shareMessage(shareLastSel, makeLink(shareToken)))) ? 'Message + link copied' : 'Copy failed');
}
function doShareQr() {
  if (!shareToken) return;
  markShared(shareLastSel);
  const link = makeLink(shareToken);
  const box = $('sh-qr');
  box.textContent = '';
  if (link.length > QR_MAX || typeof qrcode === 'undefined') { box.appendChild(el('div', 'am-note', 'Too much for one QR code - use Send instead.')); return; }
  const qr = qrcode(0, 'L');
  qr.addData(link, 'Byte');
  qr.make();
  const img = el('img', 'xt-qr');
  img.src = qr.createDataURL(4, 4);
  img.alt = 'XTactics QR code';
  box.appendChild(img);
  box.appendChild(el('div', 'am-note', 'Friend scans with their camera, then opens the xtactics:// link.'));
}

// ---------------------------------------------------------------- paste import
function openPaste() { $('paste-text').value = ''; openModal('paste-modal'); setTimeout(() => $('paste-text').focus(), 50); }
async function doPaste() {
  const txt = $('paste-text').value;
  closeModal('paste-modal');
  await handleIncoming(txt);
}
async function pasteFromClipboard() {
  try { $('paste-text').value = await navigator.clipboard.readText(); } catch (e) { toast('Long-press the box and choose Paste'); }
}

// ---------------------------------------------------------------- wiring
function initShare() {
  $('share-btn').addEventListener('click', () => openShare(null));
  $('sh-send').addEventListener('click', doShareSend);
  $('sh-copy').addEventListener('click', doShareCopy);
  $('sh-qrbtn').addEventListener('click', doShareQr);
  $('imp-apply').addEventListener('click', applyPendingImport);
  $('imp-cancel').addEventListener('click', () => { pendingBundle = null; closeModal('imp-modal'); });
  $('paste-go').addEventListener('click', doPaste);
  $('paste-clip').addEventListener('click', pasteFromClipboard);

  // deep links: xtactics://o?d=... (and "Share -> XTactics" text, converted in MainActivity.java)
  const App = cap('App');
  if (App) {
    App.addListener('appUrlOpen', e => handleIncoming(e && e.url, true));
    App.getLaunchUrl().then(r => { if (r && r.url) handleIncoming(r.url, true); }).catch(() => {});
  }
  // browser testing / landing page: index.html#XT1...
  if (TOKEN_RE.test(location.hash)) setTimeout(() => handleIncoming(location.hash, true), 300);
}
