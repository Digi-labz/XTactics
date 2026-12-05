// XTactics - full backup / transfer as a .json FILE (includes photos, unlike links).
// Import accepts XTactics files and old TakNav exports (v1-v3).
'use strict';

function exportJson() {
  return JSON.stringify({
    app: 'xtactics', version: 4, exported: new Date().toISOString(),
    from: { id: profile.id, name: profile.username, callsign: profile.callsign || '' },
    pins: pins.filter(p => !p.src && !p.isLoc),
    lines: lines.filter(l => !l.src),
    tracks: tracks.filter(t => !t.src)
  });
}

function downloadBlob(text, fname) {
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

async function exportFile() {
  if (!pins.some(p => !p.src) && !lines.some(l => !l.src)) { window.alert('Nothing of yours to export yet.'); return; }
  const json = exportJson();
  const who = (profile.username || 'me').replace(/[^A-Za-z0-9_-]/g, '');
  const fname = 'xtactics-' + who + '-' + new Date().toISOString().slice(0, 10) + '.json';
  const FS = cap('Filesystem'), S = cap('Share');
  if (!FS || !S) { downloadBlob(json, fname); return; }
  try {
    // 'CACHE' string (Directory enum isn't on the global plugin proxy); encoding utf8 or the
    // native side treats data as base64 and the file arrives as garbage (TakNav v008/v015 fixes)
    const res = await FS.writeFile({ path: fname, data: json, directory: 'CACHE', encoding: 'utf8', recursive: true });
    await S.share({ title: 'XTactics map file', dialogTitle: 'Send your map file to...', files: [res.uri] });
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    if (/cancel/i.test(msg)) return;
    downloadBlob(json, fname);
    window.alert('Share sheet failed (' + msg + ').\nSaved the file to your Downloads instead.');
  }
}

/** Turn a file's contents into a merge bundle. */
function fileToBundle(data) {
  const arr = Array.isArray(data) ? { pins: data } : data;
  const legacy = arr.app !== 'xtactics';
  const fix = (list, prefix) => (Array.isArray(list) ? list : []).filter(Boolean).map(x => {
    const it = Object.assign({}, x);
    delete it.id; delete it.src; delete it.via;
    it.uid = it.uid || (prefix + (it.id || '') + '-' + Math.round((it.lat || (it.pts && it.pts[0] && it.pts[0].lat) || 0) * 1e5));
    it.photos = Array.isArray(it.photos) ? it.photos : [];
    it.msgs = Array.isArray(it.msgs) ? it.msgs : [];
    it.upd = it.upd || it.ts || 0;
    return it;
  });
  return {
    legacy,
    from: arr.from && arr.from.id ? { id: String(arr.from.id), name: String(arr.from.name || 'Unknown'), callsign: String(arr.from.callsign || '') } : null,
    pins: fix(arr.pins, 'P').filter(p => typeof p.lat === 'number' && typeof p.lng === 'number'),
    lines: fix(arr.lines, 'L').filter(l => Array.isArray(l.pts) && l.pts.length >= 2),
    tracks: fix(arr.tracks, 'T').filter(t => Array.isArray(t.pts) && t.pts.length >= 2),
    del: [], focus: null, at: Date.parse(arr.exported) || Date.now()
  };
}

function initFileTransfer() {
  $('export-btn').addEventListener('click', () => { closeMenu(); exportFile(); });
  $('import-btn').addEventListener('click', () => { closeMenu(); $('import-input').click(); });
  $('import-input').addEventListener('change', () => {
    const inp = $('import-input');
    const f = inp.files && inp.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      // a text file holding a share link works too
      if (TOKEN_RE.test(reader.result)) { handleIncoming(reader.result); return; }
      let data;
      try { data = JSON.parse(reader.result); } catch (e) { window.alert('Not a valid XTactics / TakNav file.'); return; }
      if (!data || !(Array.isArray(data) || Array.isArray(data.pins))) { window.alert('Not a valid XTactics / TakNav file.'); return; }
      showImportPreview(fileToBundle(data), f.name);
    };
    reader.readAsText(f);
    inp.value = '';
  });
}
