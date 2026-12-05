/**
 * XTactics — Google Drive File-Host Sync (Google Apps Script Web App)
 *
 * Stores separate passcode-protected groups as subfolders inside "XTactics Sync"
 * in your Google Drive. Every group requires its exact passcode for joining,
 * uploading map data, downloading map data, listing members, or sharing GPS location.
 *
 * Folder layout in Google Drive:
 *   XTactics Sync/
 *     GROUP_<SLUG>/
 *       meta.json             (group name, SHA-256 passcode hash, member list, live locations)
 *       member_<id>.json      (each member's uploaded pins, lines, tracks, event responses)
 *
 * Setup (2 minutes): see SETUP_GOOGLE.md
 */

var ROOT_FOLDER_NAME = 'XTactics Sync';

function doGet(e) {
  return jsonOut({
    ok: true,
    app: 'xtactics-google-sync',
    version: 2,
    passcodeProtected: true,
    folder: ROOT_FOLDER_NAME,
    serverTime: Date.now()
  });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var req = JSON.parse(raw);
    var action = String(req.action || 'ping');

    if (action === 'ping') {
      getOrCreateRootFolder();
      return jsonOut({
        ok: true,
        app: 'xtactics-google-sync',
        version: 2,
        passcodeProtected: true,
        folder: ROOT_FOLDER_NAME,
        serverTime: Date.now()
      });
    }
    if (action === 'createGroup') return withLock(function () { return handleCreateGroup(req); });
    if (action === 'joinGroup') return withLock(function () { return handleJoinGroup(req); });
    if (action === 'leaveGroup') return withLock(function () { return handleLeaveGroup(req); });
    if (action === 'members') return handleMembers(req);
    if (action === 'upload') return withLock(function () { return handleUpload(req); });
    if (action === 'download') return handleDownload(req);
    if (action === 'updateLocation') return withLock(function () { return handleUpdateLocation(req); });

    return jsonOut({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- Drive & crypto helpers
function getOrCreateRootFolder() {
  var it = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(ROOT_FOLDER_NAME);
}

function groupSlug(nameOrCode) {
  return String(nameOrCode || '').trim().toUpperCase().replace(/[^A-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32);
}

function cleanId(id) {
  return String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
}

function hashPasscode(slug, passcode) {
  var input = 'xtactics-v2:' + slug + ':' + String(passcode || '');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function verifyPasscode(meta, slug, passcode) {
  if (!meta) return false;
  if (!meta.passHash) return false;
  var provided = String(passcode || '');
  if (!provided) return false;
  return hashPasscode(slug, provided) === meta.passHash;
}

function findGroupFolder(nameOrCode) {
  var slug = groupSlug(nameOrCode);
  if (!slug) return null;
  var root = getOrCreateRootFolder();
  var it = root.getFoldersByName('GROUP_' + slug);
  return it.hasNext() ? it.next() : null;
}

function readJsonFile(folder, filename, fallback) {
  var it = folder.getFilesByName(filename);
  if (!it.hasNext()) return fallback;
  try {
    return JSON.parse(it.next().getBlob().getDataAsString('UTF-8'));
  } catch (e) {
    return fallback;
  }
}

function writeJsonFile(folder, filename, data) {
  var txt = JSON.stringify(data);
  var it = folder.getFilesByName(filename);
  if (it.hasNext()) {
    var file = it.next();
    file.setContent(txt);
    while (it.hasNext()) { try { it.next().setTrashed(true); } catch (e) {} }
    return file;
  }
  return folder.createFile(filename, txt, MimeType.PLAIN_TEXT);
}

function upsertMemberMeta(meta, member, extra) {
  if (!meta.members || typeof meta.members !== 'object') meta.members = {};
  var id = cleanId(member && member.id);
  if (!id) return null;
  var prev = meta.members[id] || { id: id, joinedAt: Date.now() };
  if (member.name) prev.name = String(member.name).slice(0, 32);
  if (member.callsign != null) prev.callsign = String(member.callsign).slice(0, 20);
  if (member.color) prev.color = String(member.color).slice(0, 16);
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) prev[k] = extra[k];
    }
  }
  meta.members[id] = prev;
  return prev;
}

function publicMembers(meta) {
  return Object.keys((meta && meta.members) || {}).map(function (k) { return meta.members[k]; });
}

function requireAuthorizedGroup(req) {
  var rawName = req.group || req.code || req.name || '';
  var slug = groupSlug(rawName);
  if (!slug) return { error: jsonOut({ ok: false, error: 'Missing group name' }) };
  var folder = findGroupFolder(slug);
  if (!folder) return { error: jsonOut({ ok: false, notFound: true, error: 'No group named "' + String(rawName).trim() + '"' }) };
  var meta = readJsonFile(folder, 'meta.json', null);
  if (!meta) return { error: jsonOut({ ok: false, notFound: true, error: 'Group metadata missing' }) };
  if (!verifyPasscode(meta, slug, req.passcode)) {
    return { error: jsonOut({ ok: false, authFailed: true, error: 'Wrong passcode for group "' + (meta.name || rawName) + '"' }) };
  }
  return { slug: slug, folder: folder, meta: meta };
}

// ---------------------------------------------------------------- actions
function handleCreateGroup(req) {
  var name = String(req.name || req.group || '').trim().slice(0, 40);
  var passcode = String(req.passcode || '').trim();
  if (!name) return jsonOut({ ok: false, error: 'Enter a group name' });
  if (passcode.length < 3) return jsonOut({ ok: false, error: 'Passcode must be at least 3 characters' });

  var slug = groupSlug(name);
  if (!slug) return jsonOut({ ok: false, error: 'Group name must contain letters or numbers' });

  var root = getOrCreateRootFolder();
  if (root.getFoldersByName('GROUP_' + slug).hasNext()) {
    return jsonOut({ ok: false, exists: true, error: 'A group named "' + name + '" already exists — use Join instead' });
  }

  var member = req.member || {};
  var mid = cleanId(member.id);
  var folder = root.createFolder('GROUP_' + slug);
  var meta = {
    code: slug,
    name: name,
    passHash: hashPasscode(slug, passcode),
    createdAt: Date.now(),
    createdBy: mid || 'setup',
    members: {}
  };
  if (mid) {
    upsertMemberMeta(meta, member, { joinedAt: Date.now(), lastSync: null, shareLoc: false, loc: null });
  }
  writeJsonFile(folder, 'meta.json', meta);
  return jsonOut({
    ok: true,
    code: slug,
    name: name,
    members: publicMembers(meta)
  });
}

function handleJoinGroup(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  var member = req.member || {};
  var mid = cleanId(member.id);
  if (!mid) return jsonOut({ ok: false, error: 'Missing member id' });

  upsertMemberMeta(auth.meta, member, {});
  writeJsonFile(auth.folder, 'meta.json', auth.meta);

  return jsonOut({
    ok: true,
    code: auth.slug,
    name: auth.meta.name || auth.slug,
    members: publicMembers(auth.meta)
  });
}

function handleLeaveGroup(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  var mid = cleanId(req.memberId);
  if (!mid) return jsonOut({ ok: false, error: 'Missing member id' });

  if (auth.meta.members && auth.meta.members[mid]) {
    delete auth.meta.members[mid];
    writeJsonFile(auth.folder, 'meta.json', auth.meta);
  }
  var it = auth.folder.getFilesByName('member_' + mid + '.json');
  while (it.hasNext()) { try { it.next().setTrashed(true); } catch (e) {} }
  return jsonOut({ ok: true });
}

function handleMembers(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  return jsonOut({
    ok: true,
    code: auth.slug,
    name: auth.meta.name || auth.slug,
    members: publicMembers(auth.meta),
    serverTime: Date.now()
  });
}

function handleUpload(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  var member = req.member || {};
  var mid = cleanId(member.id);
  if (!mid) return jsonOut({ ok: false, error: 'Missing member id' });

  var payload = req.payload || {};
  var now = Date.now();
  var fileData = {
    v: 2,
    group: auth.slug,
    from: {
      id: mid,
      name: String(member.name || 'Unknown').slice(0, 32),
      callsign: String(member.callsign || '').slice(0, 20),
      color: String(member.color || '#3b82f6').slice(0, 16)
    },
    pins: Array.isArray(payload.pins) ? payload.pins : [],
    lines: Array.isArray(payload.lines) ? payload.lines : [],
    tracks: Array.isArray(payload.tracks) ? payload.tracks : [],
    del: Array.isArray(payload.del) ? payload.del.slice(-300) : [],
    responses: (payload.responses && typeof payload.responses === 'object') ? payload.responses : {},
    updatedAt: now
  };
  writeJsonFile(auth.folder, 'member_' + mid + '.json', fileData);

  var extra = { lastSync: now };
  if (typeof req.shareLoc === 'boolean') {
    extra.shareLoc = req.shareLoc;
    if (!req.shareLoc) extra.loc = null;
  }
  if (req.loc && typeof req.loc.lat === 'number' && typeof req.loc.lng === 'number') {
    extra.loc = {
      lat: req.loc.lat,
      lng: req.loc.lng,
      acc: req.loc.acc || null,
      t: req.loc.t || now,
      src: req.loc.src || 'gps'
    };
    extra.shareLoc = true;
  }
  upsertMemberMeta(auth.meta, member, extra);
  writeJsonFile(auth.folder, 'meta.json', auth.meta);

  return jsonOut({
    ok: true,
    uploadedAt: now,
    counts: { pins: fileData.pins.length, lines: fileData.lines.length, tracks: fileData.tracks.length }
  });
}

function handleUpdateLocation(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  var member = req.member || {};
  var mid = cleanId(member.id);
  if (!mid) return jsonOut({ ok: false, error: 'Missing member id' });

  var now = Date.now();
  var locObj = null;
  if (req.loc && typeof req.loc.lat === 'number' && typeof req.loc.lng === 'number') {
    locObj = {
      lat: req.loc.lat,
      lng: req.loc.lng,
      acc: req.loc.acc || null,
      t: req.loc.t || now,
      src: req.loc.src || 'gps'
    };
  }
  upsertMemberMeta(auth.meta, member, {
    shareLoc: !!locObj,
    loc: locObj,
    lastLocAt: locObj ? now : null
  });
  writeJsonFile(auth.folder, 'meta.json', auth.meta);
  return jsonOut({ ok: true, updatedAt: now, sharing: !!locObj });
}

function handleDownload(req) {
  var auth = requireAuthorizedGroup(req);
  if (auth.error) return auth.error;

  var mid = cleanId(req.memberId);
  var files = [];
  var it = auth.folder.getFiles();
  while (it.hasNext()) {
    var f = it.next();
    var nm = f.getName();
    if (nm.indexOf('member_') !== 0 || nm.slice(-5) !== '.json') continue;
    if (mid && nm === 'member_' + mid + '.json') continue;
    try {
      var parsed = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
      if (parsed && parsed.from) files.push(parsed);
    } catch (e) {}
  }

  return jsonOut({
    ok: true,
    code: auth.slug,
    name: auth.meta.name || auth.slug,
    members: publicMembers(auth.meta),
    files: files,
    serverTime: Date.now()
  });
}
