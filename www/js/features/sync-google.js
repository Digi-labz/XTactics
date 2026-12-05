// XTactics - Google Drive file-host sync (via your own Google Apps Script Web App).
// Supports multiple separate passcode-protected groups inside "XTactics Sync/GROUP_<SLUG>/".
// Manual-first by default: NEVER uploads/downloads map data or shares your GPS location
// automatically unless you click Upload/Download/Send Location or explicitly toggle Auto-sync / Share GPS ON.
'use strict';

const LOC_SHARE_INTERVAL_MS = 10 * 60 * 1000;   // ~10 minutes between live GPS updates (when enabled)
const AUTO_PULL_INTERVAL_MS = 60 * 1000;        // auto-sync check every 60 seconds (only when Auto-sync is ON)

const Sync = {
  connected: false,
  uid: null,                 // profile.id (member id in Google Drive group)
  status: 'Off (links only)',
  lastSync: 0,
  lastUpload: 0,
  lastDownload: 0,
  lastLocPush: 0,
  membersCache: [],
  pushTimer: null,
  pollTimer: null,
  locTimer: null,
  busy: false,
  _listenersWired: false,

  active() {
    return Settings.mode === 'google' && this.connected && !!Settings.gdUrl;
  },

  autoEnabled() {
    return this.active() && Settings.autoSync === true;
  },

  setStatus(s) {
    this.status = s;
    const e = $('st-gd-status');
    if (e) e.textContent = s;
    const g = $('grp-sync-status');
    if (g) g.textContent = s;
    if (typeof paintModeBadge === 'function') paintModeBadge();
  },

  memberInfo() {
    return {
      id: hasProfile() ? profile.id : '',
      name: hasProfile() ? profile.username : 'Unknown',
      callsign: hasProfile() ? (profile.callsign || '') : '',
      color: myColor()
    };
  },

  rememberGroup(code, name, pass) {
    if (!code) return;
    if (!Array.isArray(Settings.gdSavedGroups)) Settings.gdSavedGroups = [];
    const idx = Settings.gdSavedGroups.findIndex(g => g && g.code === code);
    const rec = { code: code, name: name || code, pass: pass || '' };
    if (idx >= 0) Settings.gdSavedGroups[idx] = rec;
    else Settings.gdSavedGroups.push(rec);
  },

  forgetGroup(code) {
    if (!Array.isArray(Settings.gdSavedGroups)) return;
    Settings.gdSavedGroups = Settings.gdSavedGroups.filter(g => g && g.code !== code);
  },

  /** Send a JSON request to the Google Apps Script Web App (text/plain avoids CORS preflight). */
  async rpc(body) {
    const url = (Settings.gdUrl || '').trim();
    if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(url) && !/^https?:\/\//i.test(url)) {
      throw new Error('Invalid Google Drive Sync URL');
    }
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow'
    });
    const text = await resp.text();
    let data;
    try { data = JSON.parse(text); } catch (e) {
      throw new Error('Unexpected response from Google script (make sure Web App access is set to "Anyone")');
    }
    if (!resp.ok || !data || data.ok === false) {
      const err = new Error((data && data.error) || ('HTTP ' + resp.status));
      if (data && data.notFound) err.notFound = true;
      if (data && data.authFailed) err.authFailed = true;
      if (data && data.exists) err.exists = true;
      throw err;
    }
    return data;
  },

  wireLifecycle() {
    if (this._listenersWired) return;
    this._listenersWired = true;
    const onWake = () => {
      if (!this.active() || !Settings.gdGroup) return;
      if (this.autoEnabled()) this.download(true);
      if (Settings.shareLoc === true && (Date.now() - this.lastLocPush) >= LOC_SHARE_INTERVAL_MS) {
        this.pushLocationNow(true);
      }
    };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) onWake(); });
    window.addEventListener('resume', onWake);
  },

  async start() {
    this.stop();
    if (Settings.mode !== 'google') { this.setStatus('Off (links only)'); return false; }
    if (!Settings.gdUrl) { this.setStatus('Paste your Google Drive Sync URL'); return false; }
    if (!hasProfile()) return false;
    this.wireLifecycle();
    try {
      this.setStatus('Connecting to Google Drive...');
      const res = await this.rpc({ action: 'ping' });
      this.connected = true;
      this.uid = profile.id;
      const modeTag = Settings.autoSync === true ? 'Auto-sync ON' : 'Manual sync';
      this.setStatus('Connected \u00b7 ' + modeTag + ' \u00b7 ' + (res.folder || 'XTactics Sync'));
      this.applyAutoSync();
      this.applyLocationSharing(false);
      // Only auto-upload/download if the user explicitly turned Auto-sync ON
      if (Settings.gdGroup && Settings.gdGroupPass && this.autoEnabled()) {
        await this.upload(true);
        await this.download(true);
      }
      return true;
    } catch (e) {
      this.connected = false;
      this.uid = null;
      this.setStatus('Not connected: ' + (e && e.message ? e.message : e));
      return false;
    }
  },

  stop() {
    clearTimeout(this.pushTimer); this.pushTimer = null;
    clearInterval(this.pollTimer); this.pollTimer = null;
    clearInterval(this.locTimer); this.locTimer = null;
    this.connected = false;
    this.uid = null;
  },

  /** Turn periodic background polling on/off to match Settings.autoSync (strictly opt-in). */
  applyAutoSync() {
    clearInterval(this.pollTimer);
    this.pollTimer = null;
    if (!this.active() || !Settings.gdGroup) return;
    if (Settings.autoSync === true) {
      this.pollTimer = setInterval(() => {
        if (this.autoEnabled() && Settings.gdGroup) this.download(true);
      }, AUTO_PULL_INTERVAL_MS);
    }
  },

  /** Turn 10-minute GPS location sharing timer on/off to match Settings.shareLoc (strictly opt-in). */
  applyLocationSharing(sendImmediately) {
    clearInterval(this.locTimer);
    this.locTimer = null;
    if (!this.active() || !Settings.gdGroup) return;
    if (Settings.shareLoc === true) {
      if (sendImmediately) this.pushLocationNow(true);
      this.locTimer = setInterval(() => {
        if (this.active() && Settings.gdGroup && Settings.shareLoc === true) {
          this.pushLocationNow(true);
        }
      }, LOC_SHARE_INTERVAL_MS);
    }
  },

  /** Called by gps.js on each live fix; ONLY sends an update if Share GPS is explicitly ON and ~10 min elapsed. */
  maybePushLocation(fix) {
    if (!this.active() || !Settings.gdGroup || Settings.shareLoc !== true || !fix) return;
    if ((Date.now() - this.lastLocPush) < LOC_SHARE_INTERVAL_MS) return;
    this.pushLocationNow(true, fix);
  },

  /** Push current GPS / Wi-Fi / Data location to the active group right now (on click or 10-min timer). */
  async pushLocationNow(silent, knownFix) {
    if (!this.active() || !Settings.gdGroup) {
      if (!silent) toast('Join a Google Drive group first');
      return false;
    }
    try {
      const fix = knownFix || (await locateOnce(silent));
      if (!fix) {
        if (!silent) toast('Could not get a GPS / Wi-Fi location to share');
        return false;
      }
      this.lastLocPush = Date.now();
      await this.rpc({
        action: 'updateLocation',
        group: Settings.gdGroup,
        passcode: Settings.gdGroupPass || '',
        member: this.memberInfo(),
        loc: {
          lat: r6(fix.lat),
          lng: r6(fix.lng),
          acc: fix.acc ? Math.round(fix.acc) : null,
          t: fix.t || Date.now(),
          src: fix.src || 'gps'
        }
      });
      if (!silent) toast('Location shared with "' + (Settings.gdGroupName || Settings.gdGroup) + '"');
      if (typeof renderGroupPanel === 'function' && !$('group-modal').classList.contains('hidden')) {
        renderGroupPanel();
      }
      return true;
    } catch (e) {
      if (!silent) toast('Location share failed: ' + (e && e.message ? e.message : e), 5000);
      return false;
    }
  },

  /** Clear my live location dot from the active group. */
  async clearSharedLocation() {
    if (!this.active() || !Settings.gdGroup) return;
    try {
      await this.rpc({
        action: 'updateLocation',
        group: Settings.gdGroup,
        passcode: Settings.gdGroupPass || '',
        member: this.memberInfo(),
        loc: null
      });
      this.lastLocPush = 0;
    } catch (e) {}
  },

  // ---------------------------------------------------------------- auto-push hook
  queuePush() {
    if (!this.autoEnabled() || !Settings.gdGroup) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.upload(true), 3500);
  },

  deleteRemote(u) {
    if (this.autoEnabled() && Settings.gdGroup) this.queuePush();
  },

  async profileChanged() {
    if (!this.active() || !Settings.gdGroup) return;
    this.uid = profile.id;
    if (this.autoEnabled()) this.queuePush();
  },

  async pushResponse(pin, r) {
    if (!this.active() || !Settings.gdGroup) return;
    if (this.autoEnabled()) this.queuePush();
  },

  async follow() {},
  async unfollow() {},

  // ---------------------------------------------------------------- build upload payload
  collectMyResponses() {
    const out = {};
    if (!hasProfile()) return out;
    eventPins().forEach(p => {
      if (p.ev && p.ev.resp && p.ev.resp[profile.id]) {
        out[p.uid] = p.ev.resp[profile.id];
      }
    });
    return out;
  },

  buildUploadPayload() {
    const myPins = pins.filter(p => !p.src && !p.isLoc && isMine(p)).map(packPin);
    const myLines = lines.filter(l => !l.src && isMine(l)).map(packLine);
    const myTracks = tracks.filter(t => !t.src && isMine(t) && t.pts.length >= 2).map(packTrack);
    const tomb = Store.get(KEYS.tomb, []);
    return {
      pins: myPins,
      lines: myLines,
      tracks: myTracks,
      del: Array.isArray(tomb) ? tomb.slice(-300) : [],
      responses: this.collectMyResponses()
    };
  },

  /** Upload my map data (pins, lines, tracks, event responses) to the active Google Drive group. */
  async upload(silent) {
    if (!this.active()) {
      if (!silent) toast('Connect Google Drive sync in Settings first');
      return null;
    }
    if (!Settings.gdGroup) {
      if (!silent) toast('Create or join a group first');
      return null;
    }
    try {
      const payload = this.buildUploadPayload();
      const body = {
        action: 'upload',
        group: Settings.gdGroup,
        passcode: Settings.gdGroupPass || '',
        member: this.memberInfo(),
        payload: payload,
        shareLoc: Settings.shareLoc === true
      };
      // ONLY attach GPS location if the user explicitly opted into sharing their location
      if (Settings.shareLoc === true) {
        const fix = (typeof lastSeen !== 'undefined' && lastSeen && (Date.now() - lastSeen.t) < 600000)
          ? lastSeen
          : (typeof lastGpsFix !== 'undefined' && lastGpsFix && (Date.now() - lastGpsFix.t) < 600000 ? lastGpsFix : null);
        if (fix) {
          body.loc = { lat: r6(fix.lat), lng: r6(fix.lng), acc: fix.acc ? Math.round(fix.acc) : null, t: fix.t || Date.now(), src: fix.src || 'gps' };
          this.lastLocPush = Date.now();
        }
      }
      const res = await this.rpc(body);
      this.lastUpload = Date.now();
      this.lastSync = this.lastUpload;
      this.okStatus('Uploaded');
      if (!silent) {
        const c = res.counts || { pins: payload.pins.length, lines: payload.lines.length, tracks: payload.tracks.length };
        toast('Uploaded to "' + (Settings.gdGroupName || Settings.gdGroup) + '" (' + plural(c.pins, 'pin') + ', ' + plural(c.lines, 'line') + ', ' + plural(c.tracks, 'track') + ')');
      }
      return res;
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      this.setStatus('Upload error: ' + msg);
      if (!silent) toast('Upload failed: ' + msg, 5000);
      return null;
    }
  },

  /** Download friends' map data + live GPS locations from the active Google Drive group. */
  async download(silent) {
    if (!this.active()) {
      if (!silent) toast('Connect Google Drive sync in Settings first');
      return null;
    }
    if (!Settings.gdGroup) {
      if (!silent) toast('Create or join a group first');
      return null;
    }
    try {
      const grpCode = Settings.gdGroup;
      const res = await this.rpc({
        action: 'download',
        group: grpCode,
        passcode: Settings.gdGroupPass || '',
        memberId: hasProfile() ? profile.id : ''
      });
      if (res.name && res.name !== Settings.gdGroupName) {
        Settings.gdGroupName = res.name;
        this.rememberGroup(grpCode, res.name, Settings.gdGroupPass);
        saveSettings();
      }
      this.membersCache = Array.isArray(res.members) ? res.members : [];
      const seenUids = new Set();
      let totalNew = 0, totalUpd = 0;

      // 1. Merge each friend's map data file in this group
      (res.files || []).forEach(file => {
        if (!file || !file.from || !file.from.id) return;
        if (hasProfile() && file.from.id === profile.id) return;
        const from = {
          id: String(file.from.id),
          name: String(file.from.name || 'Unknown'),
          callsign: String(file.from.callsign || '')
        };
        const pList = (file.pins || []).map(unpackPin).filter(Boolean);
        const lList = (file.lines || []).map(unpackLine).filter(Boolean);
        const tList = (file.tracks || []).map(unpackTrack).filter(Boolean);
        pList.forEach(x => { if (!x.ownerId) x.ownerId = from.id; x.gdGroup = grpCode; seenUids.add(x.uid); });
        lList.forEach(x => { if (!x.ownerId) x.ownerId = from.id; x.gdGroup = grpCode; seenUids.add(x.uid); });
        tList.forEach(x => { if (!x.ownerId) x.ownerId = from.id; x.gdGroup = grpCode; seenUids.add(x.uid); });

        const b = {
          from,
          pins: pList,
          lines: lList,
          tracks: tList,
          del: Array.isArray(file.del) ? file.del : [],
          at: file.updatedAt || Date.now()
        };
        const r = mergeIncoming(b, false, 'gd');
        (r.fresh || []).forEach(it => { it.gdGroup = grpCode; });
        totalNew += (r.newPins || 0) + (r.newLines || 0) + (r.newTracks || 0);
        totalUpd += (r.updPins || 0) + (r.updLines || 0) + (r.updTracks || 0);

        if (file.responses && typeof file.responses === 'object') {
          let rChanged = false;
          Object.keys(file.responses).forEach(evUid => {
            const p = findPinByUid(evUid);
            const rr = file.responses[evUid];
            if (!p || !p.ev || !rr) return;
            p.ev.resp = p.ev.resp || {};
            const prev = p.ev.resp[from.id];
            if (!prev || (prev.t || 0) < (rr.t || 0)) {
              p.ev.resp[from.id] = { n: rr.n || displayName(from.name, from.callsign), s: rr.s, note: rr.note || '', t: rr.t || Date.now() };
              rChanged = true;
              refreshPopup(p);
            }
          });
          if (rChanged) Store.set(KEYS.pins, pins);
        }
      });

      // 2. Apply live GPS location markers for members sharing their location in this group
      const activeLocUids = new Set();
      this.membersCache.forEach(m => {
        if (!m || !m.id || (hasProfile() && m.id === profile.id)) return;
        if (!m.shareLoc || !m.loc || typeof m.loc.lat !== 'number' || typeof m.loc.lng !== 'number') return;
        const u = 'LOC-' + grpCode + '-' + m.id;
        activeLocUids.add(u);
        seenUids.add(u);
        const tm = m.loc.t ? new Date(m.loc.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
        const lbl = (m.callsign || m.name || 'Friend') + (tm ? ' @ ' + tm : '');
        let p = findPinByUid(u);
        const data = {
          uid: u,
          lat: m.loc.lat,
          lng: m.loc.lng,
          name: lbl,
          color: m.color || '#38bdf8',
          shape: 'circle',
          icon: '\ud83e\uddcd',
          owner: m.name || 'Friend',
          ownerId: m.id,
          ts: m.loc.t || Date.now(),
          upd: m.loc.t || Date.now(),
          isLoc: true,
          locAcc: m.loc.acc || null,
          locSrc: m.loc.src || 'gps',
          via: 'gd',
          gdGroup: grpCode,
          msgs: [],
          photos: []
        };
        if (p) {
          Object.assign(p, data);
        } else {
          p = Object.assign({}, data, { src: m.id });
          pins.push(p);
        }
        registerLayer(m.id, m.name, m.callsign);
        normalizePin(p);
        if (!p.id) p.id = nextId++;
        repaintPin(p);
      });

      // 3. Drop items from THIS group that were deleted or belong to members who left
      const gone = x => x.via === 'gd' && x.src && (!x.gdGroup || x.gdGroup === grpCode) && !seenUids.has(x.uid);
      if (pins.some(gone) || lines.some(gone) || tracks.some(gone)) {
        pins.filter(gone).forEach(p => removePinMarker(p.id));
        pins = pins.filter(x => !gone(x));
        lines = lines.filter(x => !gone(x));
        tracks = tracks.filter(x => !gone(x));
      }
      Store.set(KEYS.pins, pins);
      Store.set(KEYS.lines, lines);
      Store.set(KEYS.tracks, tracks);
      saveLayers();
      applyVisibility();
      refreshEventTimers();

      this.lastDownload = Date.now();
      this.lastSync = this.lastDownload;
      this.okStatus('Downloaded');
      if (!silent) {
        const locCnt = activeLocUids.size;
        const msgBits = [];
        if (totalNew) msgBits.push(totalNew + ' new');
        if (totalUpd) msgBits.push(totalUpd + ' updated');
        if (locCnt) msgBits.push(plural(locCnt, 'live friend'));
        toast('Downloaded from "' + (Settings.gdGroupName || grpCode) + '"' + (msgBits.length ? ' \u00b7 ' + msgBits.join(', ') : ' \u00b7 up to date'));
      }
      return res;
    } catch (e) {
      const msg = e && e.message ? e.message : String(e);
      this.setStatus('Download error: ' + msg);
      if (!silent) toast('Download failed: ' + msg, 5000);
      return null;
    }
  },

  async push() { return this.upload(false); },
  async pull() { return this.download(false); },

  // ---------------------------------------------------------------- group management
  groupMsg() {
    if (Settings.mode !== 'google') return 'Google Drive sync is off. Turn it on in Settings (or paste a friend\'s invite below).';
    if (!Settings.gdUrl) return 'Enter your Google Drive Sync URL in Settings (or paste a friend\'s invite below).';
    if (!this.connected) return 'Not connected yet \u2014 check Settings (status: ' + this.status + ').';
    return null;
  },

  /** Create a new passcode-protected group. Does NOT auto-upload map data or location. */
  async createGroup(gname, passcode) {
    const name = String(gname || '').trim();
    const pass = String(passcode || '').trim();
    if (!name) throw new Error('Enter a group name');
    if (pass.length < 3) throw new Error('Passcode must be at least 3 characters');
    const res = await this.rpc({
      action: 'createGroup',
      name: name,
      passcode: pass,
      member: this.memberInfo()
    });
    Settings.gdGroup = res.code;
    Settings.gdGroupName = res.name || name;
    Settings.gdGroupPass = pass;
    this.rememberGroup(res.code, Settings.gdGroupName, pass);
    saveSettings();
    this.membersCache = res.members || [];
    this.applyAutoSync();
    this.applyLocationSharing(false);
    return res;
  },

  /** Join an existing group with its name and passcode. Does NOT auto-upload map data or location. */
  async joinGroup(groupName, passcode) {
    const g = String(groupName || '').trim();
    const pass = String(passcode || '').trim();
    if (!g) throw new Error('Enter the group name');
    if (!pass) throw new Error('Enter the group passcode');
    const res = await this.rpc({
      action: 'joinGroup',
      group: g,
      passcode: pass,
      member: this.memberInfo()
    });
    Settings.gdGroup = res.code;
    Settings.gdGroupName = res.name || g;
    Settings.gdGroupPass = pass;
    this.rememberGroup(res.code, Settings.gdGroupName, pass);
    saveSettings();
    this.membersCache = res.members || [];
    this.applyAutoSync();
    this.applyLocationSharing(false);
    if (this.autoEnabled()) await this.download(true);
    return Settings.gdGroupName;
  },

  /** Switch to another saved group without uploading anything automatically. */
  async switchGroup(code) {
    const saved = (Settings.gdSavedGroups || []).find(g => g && g.code === code);
    if (!saved) throw new Error('Saved group not found');
    Settings.gdGroup = saved.code;
    Settings.gdGroupName = saved.name;
    Settings.gdGroupPass = saved.pass;
    // Reset active location sharing to off when switching groups unless user turns it on for this group?
    // Keep Settings.shareLoc as user's toggle, but do NOT auto-push on switch.
    saveSettings();
    this.membersCache = [];
    this.applyAutoSync();
    this.applyLocationSharing(false);
    this.okStatus('Switched to ' + saved.name);
    return saved;
  },

  async leaveGroup() {
    const code = Settings.gdGroup;
    const pass = Settings.gdGroupPass || '';
    if (!code) return;
    try {
      await this.rpc({
        action: 'leaveGroup',
        group: code,
        passcode: pass,
        memberId: hasProfile() ? profile.id : ''
      });
    } catch (e) { /* if already deleted on Drive, still clean up locally */ }
    this.forgetGroup(code);
    const next = (Settings.gdSavedGroups && Settings.gdSavedGroups[0]) || null;
    Settings.gdGroup = next ? next.code : '';
    Settings.gdGroupName = next ? next.name : '';
    Settings.gdGroupPass = next ? next.pass : '';
    saveSettings();
    this.membersCache = [];
    clearInterval(this.pollTimer); this.pollTimer = null;
    clearInterval(this.locTimer); this.locTimer = null;
    // Remove synced items that came from the group we just left
    const fromLeft = x => x.via === 'gd' && x.src && (!x.gdGroup || x.gdGroup === code);
    pins.filter(fromLeft).forEach(p => removePinMarker(p.id));
    pins = pins.filter(x => !fromLeft(x));
    lines = lines.filter(x => !fromLeft(x));
    tracks = tracks.filter(x => !fromLeft(x));
    Store.set(KEYS.pins, pins);
    Store.set(KEYS.lines, lines);
    Store.set(KEYS.tracks, tracks);
    applyVisibility();
  },

  async groupMembers(code) {
    const res = await this.rpc({
      action: 'members',
      group: code || Settings.gdGroup,
      passcode: Settings.gdGroupPass || ''
    });
    this.membersCache = Array.isArray(res.members) ? res.members : [];
    return this.membersCache;
  },

  /** Parse a pasted invite text containing Google Sync URL, Group name, and Passcode. */
  parseInvite(text) {
    const s = String(text || '');
    const urlM = s.match(/https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec/i);
    const noUrl = urlM ? s.replace(urlM[0], ' ') : s;
    const grpM = noUrl.match(/(?:^|\n)[ \t]*(?:group(?:[ \t]+name|[ \t]+code)?)[ \t]*[:#][ \t]*([^\r\n]+)/i);
    const passM = noUrl.match(/(?:^|\n)[ \t]*(?:passcode|password|pass)[ \t]*[:#][ \t]*([^\r\n]+)/i);
    return {
      url: urlM ? urlM[0].trim() : '',
      group: grpM ? grpM[1].trim() : '',
      passcode: passM ? passM[1].trim() : ''
    };
  },

  okStatus(verb) {
    const tm = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const modeTag = Settings.autoSync === true ? 'Auto-sync ON' : 'Manual sync';
    this.setStatus('Connected \u00b7 ' + modeTag + ' \u00b7 ' + (verb || 'ready') + ' ' + tm);
  }
};
