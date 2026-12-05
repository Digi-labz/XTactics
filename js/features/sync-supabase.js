// XTactics - OPTIONAL live sync through your own free Supabase project (Settings > Sharing mode).
// Off by default; the app works fully without it. Setup: SETUP_SUPABASE.md + supabase/schema.sql.
//
// How it works
//  * Each phone signs in anonymously (no email/password). Your profile still lives on the phone.
//  * Items you share (or mark Global) are upserted to xt_items. Global pins are readable by
//    every signed-in user of YOUR project; shared items by people who follow you.
//  * Opening someone's XTactics link while sync is on also follows them (xt_follows), so
//    their later changes arrive live (Realtime) and every 60 s as a fallback.
//  * Event responses go to xt_responses and show on the event pin for everyone who sees it.
'use strict';

const Sync = {
  client: null,
  uid: null,          // Supabase auth user id (this phone)
  status: 'off',
  lastSync: 0,
  pushTimer: null,
  pullTimer: null,
  poll: null,
  channel: null,
  pushed: Store.get('xt.sbpushed.v1', {}),    // uid -> {t: upd last pushed, g: group it was pushed under}
  delQueue: Store.get('xt.sbdel.v1', []),

  active() { return Settings.mode === 'supabase' && !!this.client && !!this.uid; },

  setStatus(s) {
    this.status = s;
    const e = $('st-sb-status');
    if (e) e.textContent = s;
  },

  loadLib() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = el('script');
      s.src = 'vendor/supabase.js';   // bundled in the APK - no CDN
      s.onload = () => res();
      s.onerror = () => rej(new Error('vendor/supabase.js missing'));
      document.head.appendChild(s);
    });
  },

  async start() {
    this.stop();
    if (Settings.mode !== 'supabase') { this.setStatus('Off (links only)'); return false; }
    if (!Settings.sbUrl || !Settings.sbKey) { this.setStatus('Enter your Supabase URL and anon key'); return false; }
    if (!hasProfile()) return false;
    try {
      this.setStatus('Connecting...');
      await this.loadLib();
      this.client = window.supabase.createClient(Settings.sbUrl.trim(), Settings.sbKey.trim(), {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: 'xt.sb.auth' }
      });
      let { data } = await this.client.auth.getSession();
      let user = data && data.session && data.session.user;
      if (!user) {
        const r = await this.client.auth.signInAnonymously();
        if (r.error) throw r.error;
        user = r.data.user;
      }
      this.uid = user.id;
      await this.profileChanged();
      if (Settings.sbGroup) await this.syncGroupFollows();   // re-follow members after a reconnect
      this.subscribe();
      this.poll = setInterval(() => this.pull(), 60000);
      await this.push();
      await this.pull();
      return true;
    } catch (e) {
      this.client = null; this.uid = null;
      const msg = e && e.message ? e.message : String(e);
      this.setStatus('Not connected: ' + msg + (/anonymous/i.test(msg) ? ' (turn on anonymous sign-ins, see SETUP_SUPABASE.md)' : ''));
      return false;
    }
  },

  stop() {
    clearInterval(this.poll); this.poll = null;
    if (this.channel && this.client) { try { this.client.removeChannel(this.channel); } catch (e) {} }
    this.channel = null;
    this.client = null; this.uid = null;
  },

  subscribe() {
    const again = () => this.pullSoon();
    this.channel = this.client.channel('xt-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xt_items' }, again)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xt_responses' }, again)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'xt_group_members' }, () => { this.pullSoon(); if (typeof renderGroupPanel === 'function') renderGroupPanel(); })
      .subscribe();
  },

  async profileChanged() {
    if (!this.client || !this.uid || !hasProfile()) return;
    await this.client.from('xt_profiles').upsert({
      id: this.uid, profile_id: profile.id, username: profile.username, callsign: profile.callsign || null, updated_at: new Date().toISOString()
    });
  },

  // ---------------------------------------------------------- push my shared + global items
  queuePush() {
    if (!this.active()) return;
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.push(), 2500);
  },

  rowsToPush() {
    const rows = [];
    const g = Settings.sbGroup || null;   // group code: rows are visible to the whole group
    const lastPushed = u => {
      const rec = this.pushed[u];
      return rec && typeof rec === 'object' ? rec : { t: rec || 0, g: null };
    };
    const add = (it, kind, data) => {
      const rec = lastPushed(it.uid);
      if (rec.t === it.upd && rec.g === g) return;   // unchanged since the last push
      rows.push({ id: it.uid, owner: this.uid, kind, is_global: !!it.global, group_code: g, data, updated_at: new Date(it.upd || Date.now()).toISOString() });
    };
    pins.forEach(p => { if (!p.src && !p.isLoc && isMine(p) && (p.shared || p.global || g)) add(p, 'pin', packPin(p)); });
    lines.forEach(l => { if (!l.src && isMine(l) && (l.shared || g)) add(l, 'line', packLine(l)); });
    tracks.forEach(t => { if (!t.src && isMine(t) && (t.shared || g) && t.pts.length >= 2) add(t, 'track', packTrack(t)); });
    // un-share: pushed before, but no longer shared/global (or deleted) -> remove the row
    const live = new Set(rows.map(r => r.id));
    pins.forEach(p => { if (!p.src && (p.shared || p.global || g)) live.add(p.uid); });
    lines.forEach(l => { if (!l.src && (l.shared || g)) live.add(l.uid); });
    tracks.forEach(t => { if (!t.src && (t.shared || g)) live.add(t.uid); });
    Object.keys(this.pushed).forEach(u => { if (!live.has(u)) { this.delQueue.push(u); delete this.pushed[u]; } });
    return rows;
  },

  async push() {
    if (!this.active()) return;
    try {
      const rows = this.rowsToPush();
      if (this.delQueue.length) {
        const { error } = await this.client.from('xt_items').delete().in('id', this.delQueue);
        if (!error) { this.delQueue = []; Store.set('xt.sbdel.v1', this.delQueue); }
      }
      for (let i = 0; i < rows.length; i += 50) {
        const chunk = rows.slice(i, i + 50);
        const { error } = await this.client.from('xt_items').upsert(chunk, { onConflict: 'id' });
        if (error) throw error;
        chunk.forEach(r => { this.pushed[r.id] = { t: Date.parse(r.updated_at), g: r.group_code || null }; });
      }
      Store.set('xt.sbpushed.v1', this.pushed);
      this.okStatus();
    } catch (e) { this.setStatus('Sync error (push): ' + (e.message || e)); }
  },

  deleteRemote(u) {
    if (Settings.mode !== 'supabase') return;
    this.delQueue.push(u);
    delete this.pushed[u];
    Store.set('xt.sbdel.v1', this.delQueue);
    this.queuePush();
  },

  // ---------------------------------------------------------- pull what others share
  pullSoon() { clearTimeout(this.pullTimer); this.pullTimer = setTimeout(() => this.pull(), 1200); },

  async pull() {
    if (!this.active()) return;
    try {
      const { data, error } = await this.client.from('xt_items')
        .select('id, owner, kind, is_global, data, updated_at').neq('owner', this.uid).limit(5000);
      if (error) throw error;
      const groups = {};
      const seen = new Set();
      (data || []).forEach(row => {
        const d = row.data || {};
        const oid = d.wi || ('sb:' + row.owner);
        const g = groups[oid] || (groups[oid] = { from: { id: oid, name: d.w || 'Unknown', callsign: '' }, pins: [], lines: [], tracks: [], del: [] });
        const it = row.kind === 'pin' ? unpackPin(d) : row.kind === 'line' ? unpackLine(d) : row.kind === 'track' ? unpackTrack(d) : null;
        if (!it) return;
        if (!it.ownerId) it.ownerId = oid;
        it.upd = Math.max(it.upd || 0, Date.parse(row.updated_at) || 0);
        seen.add(it.uid);
        g[row.kind + 's'].push(it);
      });
      Object.values(groups).forEach(b => mergeIncoming(b, false, 'sb'));
      // items that came from Supabase but are gone there now (deleted / unshared / unfollowed)
      const gone = x => x.via === 'sb' && x.src && !seen.has(x.uid);
      if (pins.some(gone) || lines.some(gone) || tracks.some(gone)) {
        pins.filter(gone).forEach(p => removePinMarker(p.id));
        pins = pins.filter(x => !gone(x)); lines = lines.filter(x => !gone(x)); tracks = tracks.filter(x => !gone(x));
        savePins(); saveLines(); saveTracks(); applyVisibility();
      }
      await this.pullResponses();
      this.lastSync = Date.now();
      this.okStatus();
    } catch (e) { this.setStatus('Sync error (pull): ' + (e.message || e)); }
  },

  async pullResponses() {
    const evs = eventPins();
    if (!evs.length) return;
    const { data, error } = await this.client.from('xt_responses')
      .select('event_id, user_id, profile_id, username, status, note, updated_at').in('event_id', evs.map(p => p.uid));
    if (error) throw error;
    let changed = false;
    (data || []).forEach(r => {
      const p = findPinByUid(r.event_id);
      if (!p || !p.ev) return;
      const key = r.profile_id || 'sb:' + r.user_id;
      const t = Date.parse(r.updated_at) || 0;
      p.ev.resp = p.ev.resp || {};
      if (!p.ev.resp[key] || (p.ev.resp[key].t || 0) < t) {
        p.ev.resp[key] = { n: r.username || '?', s: r.status, note: r.note || '', t };
        changed = true;
        refreshPopup(p);
      }
    });
    if (changed) Store.set(KEYS.pins, pins);
  },

  async pushResponse(pin, r) {
    if (!this.active()) return;
    const { error } = await this.client.from('xt_responses').upsert({
      event_id: pin.uid, user_id: this.uid, profile_id: profile.id, username: r.n, status: r.s, note: r.note || null,
      updated_at: new Date(r.t).toISOString()
    }, { onConflict: 'event_id,user_id' });
    if (error) toast('Response saved here, but sync failed: ' + error.message + ' (is the event shared to Supabase?)');
  },

  // ---------------------------------------------------------- follows
  async follow(sbUid, layerId) {
    if (layerId) { registerLayer(layerId); layers[layerId].sb = sbUid; saveLayers(); }
    if (!this.active() || sbUid === this.uid) return;
    await this.client.from('xt_follows').upsert({ follower: this.uid, followee: sbUid }, { onConflict: 'follower,followee', ignoreDuplicates: true });
    this.pullSoon();
  },

  async unfollow(layerId) {
    const sb = layers[layerId] && layers[layerId].sb;
    if (!this.active() || !sb) return;
    await this.client.from('xt_follows').delete().eq('follower', this.uid).eq('followee', sb);
  },

  // ---------------------------------------------------------- groups (Settings/Group panel -> js/features/group.js)
  groupMsg() {
    if (Settings.mode !== 'supabase') return 'Supabase sync is off (Settings -> Sharing mode).';
    if (!this.client || !this.uid) return 'Not connected yet - check Settings -> Supabase (status: ' + this.status + ').';
    return null;
  },

  /** My group membership row ({group_code, name, joined_at}) or null. */
  async myGroup() {
    if (!this.active()) return null;
    const { data, error } = await this.client.from('xt_group_members')
      .select('group_code, joined_at, xt_groups(name)').eq('user_id', this.uid).limit(1);
    if (error) throw error;
    if (!data || !data[0]) return null;
    return { group_code: data[0].group_code, joined_at: data[0].joined_at, name: (data[0].xt_groups && data[0].xt_groups.name) || '' };
  },

  async createGroup(gname) {
    const { data, error } = await this.client.rpc('xt_create_group', { gname: gname || 'XTactics group' });
    if (error) throw error;
    Settings.sbGroup = data; Settings.sbGroupName = gname || 'XTactics group'; saveSettings();
    Object.keys(this.pushed).forEach(k => delete this.pushed[k]);   // everything must go up under the group now
    await this.syncGroupFollows();
    await this.push(); this.pullSoon();
    return data;
  },

  async joinGroup(code) {
    const { data, error } = await this.client.rpc('xt_join_group', { gcode: code });
    if (error) throw error;
    if (data === 'NOTFOUND') return null;
    Settings.sbGroup = code.trim().toUpperCase(); Settings.sbGroupName = data; saveSettings();
    Object.keys(this.pushed).forEach(k => delete this.pushed[k]);
    await this.syncGroupFollows();
    await this.push(); this.pullSoon();
    return data;
  },

  async leaveGroup() {
    const code = Settings.sbGroup;
    if (!code) return;
    const { error } = await this.client.rpc('xt_leave_group', { gcode: code });
    if (error) throw error;
    Settings.sbGroup = ''; Settings.sbGroupName = ''; saveSettings();
    Object.keys(this.pushed).forEach(k => delete this.pushed[k]);
    await this.pull();   // former members' items are gone from the map now
  },

  /** Follow every member of my group (so their shared items pass the RLS read rules). */
  async syncGroupFollows() {
    if (!this.active() || !Settings.sbGroup) return;
    const { data, error } = await this.client.from('xt_group_members')
      .select('user_id').eq('group_code', Settings.sbGroup);
    if (error || !data || !data.length) return;
    const rows = data.map(m => ({ follower: this.uid, followee: m.user_id })).filter(r => r.followee !== this.uid);
    if (rows.length) await this.client.from('xt_follows').upsert(rows, { onConflict: 'follower,followee', ignoreDuplicates: true });
  },

  /** Group members' profiles (for the member list). Two queries: xt_group_members has no FK to xt_profiles. */
  async groupMembers(code) {
    const { data: mem, error } = await this.client.from('xt_group_members')
      .select('user_id, joined_at').eq('group_code', code);
    if (error) throw error;
    if (!mem || !mem.length) return [];
    const { data: prof, error: e2 } = await this.client.from('xt_profiles')
      .select('id, username, callsign').in('id', mem.map(m => m.user_id));
    if (e2) throw e2;
    const byId = {};
    (prof || []).forEach(p => { byId[p.id] = p; });
    return mem.map(m => Object.assign({}, byId[m.user_id] || {}, { user_id: m.user_id, joined_at: m.joined_at }));
  },

  okStatus() {
    this.setStatus('Connected \u00b7 device ' + this.uid.slice(0, 8) + ' \u00b7 synced ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
  }
};
