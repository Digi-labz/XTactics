// XTactics - GROUP & GOOGLE DRIVE SYNC panel:
// Create/join passcode-protected groups, switch between your saved groups,
// manually Upload / Download map data, toggle Auto-sync (off by default),
// and toggle 10-min GPS location sharing (off by default) or Send Location now.
'use strict';

let grpBusy = false;
let grpShowAdd = false;   // when true, show the Create/Join another group forms

function groupBusyGuard(fn) {
  if (grpBusy) { toast('Still working...'); return; }
  grpBusy = true;
  $('grp-busy').classList.remove('hidden');
  fn().catch(e => toast('Group: ' + (e && e.message ? e.message : e), 5000))
      .finally(() => { grpBusy = false; $('grp-busy').classList.add('hidden'); });
}

function openGroup() { grpShowAdd = false; renderGroupPanel(); openModal('group-modal'); }

function buildPasteInviteBox(container) {
  container.appendChild(el('div', 'am-sub', 'Have a friend\'s invite?'));
  const pRow = el('div', 'grp-row');
  const pInp = el('input', 'xt-input');
  pInp.placeholder = 'Paste invite message here';
  const pBtn = el('button', 'xt-mini', 'Join from invite');
  pBtn.addEventListener('click', () => groupBusyGuard(async () => {
    let txt = pInp.value.trim();
    if (!txt) {
      try { txt = await navigator.clipboard.readText(); pInp.value = txt; } catch (e) {}
    }
    const parsed = Sync.parseInvite(txt);
    if (!parsed.url && !parsed.group) { toast('No Google Sync URL or group info found in that text'); return; }
    if (parsed.url) {
      Settings.mode = 'google';
      Settings.gdUrl = parsed.url;
      saveSettings();
      const ok = await Sync.start();
      if (!ok) { toast('Could not connect: ' + Sync.status, 5000); return; }
    }
    if (parsed.group && parsed.passcode) {
      const name = await Sync.joinGroup(parsed.group, parsed.passcode);
      grpShowAdd = false;
      toast('Joined "' + name + '" (tap Upload or Download when ready)');
    } else if (parsed.group) {
      toast('Connected — enter the passcode for "' + parsed.group + '" below');
    } else {
      toast('Connected to Google Drive sync');
    }
    paintModeBadge();
    renderGroupPanel();
  }));
  pRow.append(pInp, pBtn);
  container.appendChild(pRow);
}

function buildCreateJoinForms(body, showBack) {
  if (showBack) {
    const back = el('button', 'xt-mini', '\u2190 Back to ' + (Settings.gdGroupName || Settings.gdGroup));
    back.addEventListener('click', () => { grpShowAdd = false; renderGroupPanel(); });
    body.appendChild(back);
  }

  body.appendChild(el('div', 'am-note',
    'Groups are separate and passcode-protected. Joining a group does NOT upload your map data or location until you click Upload or Send location.'));

  // ---- Join an existing group
  body.appendChild(el('div', 'am-sub', 'Join a group'));
  const jName = el('input', 'xt-input');
  jName.placeholder = 'Group name (e.g. admin or Group)';
  jName.maxLength = 40;
  const jPass = el('input', 'xt-input');
  jPass.type = 'password';
  jPass.placeholder = 'Group passcode';
  jPass.maxLength = 64;
  const jBtn = el('button', 'xt-primary', 'Join group');
  const doJoin = () => groupBusyGuard(async () => {
    const name = await Sync.joinGroup(jName.value.trim(), jPass.value.trim());
    grpShowAdd = false;
    toast('Joined "' + name + '" — tap Upload or Download when ready');
    renderGroupPanel();
  });
  jBtn.addEventListener('click', doJoin);
  jPass.addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });
  body.append(jName, jPass, jBtn);

  // ---- Create a new separate passcode-protected group
  body.appendChild(el('div', 'am-sub', 'Create a new group'));
  const cName = el('input', 'xt-input');
  cName.placeholder = 'New group name (e.g. Saturday crew)';
  cName.maxLength = 40;
  const cPass = el('input', 'xt-input');
  cPass.type = 'password';
  cPass.placeholder = 'Set a passcode (min 3 chars)';
  cPass.maxLength = 64;
  const cBtn = el('button', 'xt-primary', 'Create group');
  const doCreate = () => groupBusyGuard(async () => {
    const res = await Sync.createGroup(cName.value.trim(), cPass.value.trim());
    grpShowAdd = false;
    toast('Created "' + res.name + '" — tap Copy invite to share with friends');
    renderGroupPanel();
  });
  cBtn.addEventListener('click', doCreate);
  cPass.addEventListener('keydown', e => { if (e.key === 'Enter') doCreate(); });
  body.append(cName, cPass, cBtn);

  buildPasteInviteBox(body);
}

async function renderGroupPanel() {
  const body = $('grp-body');
  if (!body) return;
  body.textContent = '';

  // ---- not configured yet: explain + allow 1-tap paste invite
  const msg = Sync.groupMsg();
  if (msg) {
    body.appendChild(el('div', 'am-note', msg));
    const b = iconBtn('share', 'Open Settings', 'xt-accent', () => { closeModal('group-modal'); openSettings(); });
    const row = el('div', 'pin-actions'); row.appendChild(b);
    body.appendChild(row);
    buildPasteInviteBox(body);
    return;
  }

  // ---- adding/joining another group
  if (!Settings.gdGroup || grpShowAdd) {
    buildCreateJoinForms(body, !!Settings.gdGroup);
    return;
  }

  // ---- Saved groups switcher (lets you flip between e.g. "admin" and "Group" in 1 tap)
  const saved = Array.isArray(Settings.gdSavedGroups) ? Settings.gdSavedGroups : [];
  if (saved.length > 1) {
    const swRow = el('div', 'grp-switch');
    saved.forEach(g => {
      const btn = el('button', 'xt-mini' + (g.code === Settings.gdGroup ? ' on' : ''), g.name || g.code);
      btn.addEventListener('click', () => {
        if (g.code === Settings.gdGroup) return;
        groupBusyGuard(async () => {
          await Sync.switchGroup(g.code);
          toast('Switched to "' + (g.name || g.code) + '"');
          renderGroupPanel();
        });
      });
      swRow.appendChild(btn);
    });
    body.appendChild(swRow);
  }

  // ---- Active group header
  const head = el('div', 'grp-head');
  head.appendChild(el('div', 'grp-name', Settings.gdGroupName || Settings.gdGroup));
  const badge = el('div', 'grp-lock-badge', '\ud83d\udd12 PASSCODE');
  head.appendChild(badge);
  body.appendChild(head);

  const row = el('div', 'grp-row');
  const invite = el('button', 'xt-mini', 'Copy invite');
  invite.title = 'Group name, passcode, and Google Sync URL — ready to text to friends';
  invite.addEventListener('click', async () => {
    const txt = 'Join my XTactics group\nGroup: ' + (Settings.gdGroupName || Settings.gdGroup) +
      '\nPasscode: ' + (Settings.gdGroupPass || '') +
      '\nGoogle Sync URL: ' + Settings.gdUrl;
    toast((await copyText(txt)) ? 'Invite copied (with passcode) \u2014 send only to trusted friends' : txt, 4500);
  });
  const addGrp = el('button', 'xt-mini', '+ Switch / Add group');
  addGrp.addEventListener('click', () => { grpShowAdd = true; renderGroupPanel(); });
  row.append(invite, addGrp);
  body.appendChild(row);

  // ---- Explicit Manual Upload & Download map data buttons
  body.appendChild(el('div', 'am-sub', 'Map Data (manual by default)'));
  const xfer = el('div', 'pin-actions grp-xfer');
  const upBtn = el('button', 'xt-accent', '\u2b06 Upload map data');
  upBtn.title = 'Upload your pins, lines, and tracks to this group on Google Drive';
  upBtn.addEventListener('click', () => groupBusyGuard(async () => {
    await Sync.upload(false);
    renderGroupPanel();
  }));
  const dnBtn = el('button', '', '\u2b07 Download map data');
  dnBtn.title = 'Download friends\' pins, lines, tracks, and locations from this group';
  dnBtn.addEventListener('click', () => groupBusyGuard(async () => {
    await Sync.download(false);
    renderGroupPanel();
  }));
  xfer.append(upBtn, dnBtn);
  body.appendChild(xfer);

  // ---- Toggles (both OFF by default so nothing shares automatically)
  const toggles = el('div', 'grp-toggles');

  const autoRow = el('label', 'xt-check');
  const autoCb = el('input');
  autoCb.type = 'checkbox';
  autoCb.id = 'grp-autosync';
  autoCb.checked = Settings.autoSync === true;
  autoCb.addEventListener('change', () => {
    Settings.autoSync = autoCb.checked;
    saveSettings();
    Sync.applyAutoSync();
    Sync.okStatus(Settings.autoSync ? 'Auto-sync ON' : 'Manual sync');
    toast(Settings.autoSync ? 'Auto-sync ON (syncs automatically)' : 'Auto-sync OFF (only uploads/downloads when you click)');
  });
  autoRow.append(autoCb, el('span', 'xt-check-txt', 'Auto-sync map data'));
  toggles.appendChild(autoRow);

  const locWrap = el('div', 'grp-loc-wrap');
  const locRow = el('label', 'xt-check');
  const locCb = el('input');
  locCb.type = 'checkbox';
  locCb.id = 'grp-shareloc';
  locCb.checked = Settings.shareLoc === true;
  locCb.addEventListener('change', () => groupBusyGuard(async () => {
    Settings.shareLoc = locCb.checked;
    saveSettings();
    if (Settings.shareLoc) {
      Sync.applyLocationSharing(false);
      const ok = await Sync.pushLocationNow(false);
      if (ok) toast('Sharing your GPS location with "' + (Settings.gdGroupName || Settings.gdGroup) + '" (~10 min)');
    } else {
      Sync.applyLocationSharing(false);
      await Sync.clearSharedLocation();
      toast('Stopped sharing your GPS location');
    }
    renderGroupPanel();
  }));
  locRow.append(locCb, el('span', 'xt-check-txt', 'Auto-share GPS (~10 min)'));
  const sendLocBtn = el('button', 'xt-mini', 'Send location');
  sendLocBtn.title = 'Send a one-time GPS location ping to this group right now';
  sendLocBtn.addEventListener('click', () => groupBusyGuard(async () => {
    await Sync.pushLocationNow(false);
    renderGroupPanel();
  }));
  locWrap.append(locRow, sendLocBtn);
  toggles.appendChild(locWrap);

  if (Settings.shareLoc === true || Sync.lastLocPush) {
    const sub = el('div', 'am-note mono',
      Sync.lastLocPush
        ? 'Location sent ' + fmtAgo(Sync.lastLocPush) + (Settings.shareLoc ? ' \u00b7 auto updates every ~10 min' : ' \u00b7 one-time ping')
        : 'Works over GPS, Wi-Fi & mobile data');
    toggles.appendChild(sub);
  }

  const stLine = el('div', 'am-note mono', Sync.status);
  stLine.id = 'grp-sync-status';
  toggles.appendChild(stLine);
  body.appendChild(toggles);

  // ---- Members list
  body.appendChild(el('div', 'am-sub', 'Members in "' + (Settings.gdGroupName || Settings.gdGroup) + '"'));
  const mem = el('div', 'grp-members');
  mem.appendChild(el('div', 'am-note', 'Loading members...'));
  body.appendChild(mem);
  try {
    const list = await Sync.groupMembers(Settings.gdGroup);
    mem.textContent = '';
    if (!list.length) mem.appendChild(el('div', 'am-empty', 'Nobody here yet \u2014 tap Copy invite to invite friends.'));
    list.forEach(m => {
      const r = el('div', 'xt-user-row grp-mrow');
      const me = hasProfile() && m.id === profile.id;
      const info = el('div', 'xt-user-info');
      info.appendChild(el('div', 'nm', (m.name || '?') + (m.callsign ? ' (' + m.callsign + ')' : '') + (me ? ' - you' : '')));
      const bits = [];
      if (me) bits.push('this phone');
      else if (m.lastSync) bits.push('uploaded ' + fmtAgo(m.lastSync));
      else if (m.joinedAt) bits.push('joined ' + new Date(m.joinedAt).toLocaleDateString());
      if (m.shareLoc && m.loc) bits.push('GPS ' + fmtAgo(m.loc.t));
      info.appendChild(el('div', 'ct', bits.join(' \u00b7 ')));
      const dot = el('div', 'grp-dot', (m.shareLoc && m.loc) ? '\u25c9' : (me ? '\u25cf' : '\u25cb'));
      if (m.shareLoc && m.loc) dot.classList.add('live');
      r.append(dot, info);
      if (!me && m.shareLoc && m.loc && typeof m.loc.lat === 'number') {
        const go = el('button', 'xt-mini', 'Locate');
        go.addEventListener('click', () => {
          closeModal('group-modal');
          map.setView([m.loc.lat, m.loc.lng], Math.max(map.getZoom(), 16));
          const lp = findPinByUid('LOC-' + Settings.gdGroup + '-' + m.id) || findPinByUid('LOC-' + m.id);
          if (lp) setTimeout(() => openPinPopup(lp), 250);
        });
        r.appendChild(go);
      }
      mem.appendChild(r);
    });
  } catch (e) { mem.textContent = 'Could not read member list: ' + (e.message || e); }

  body.appendChild(el('div', 'am-note',
    'Nothing uploads or shares your location unless you click Upload / Send location or turn on the toggles above.'));

  const actions = el('div', 'pin-actions');
  const leave = iconBtn('trash', 'Leave group', 'danger', () => {
    if (!window.confirm('Leave "' + (Settings.gdGroupName || Settings.gdGroup) + '"?\nYour uploaded file is removed from this group on Google Drive.')) return;
    groupBusyGuard(async () => { await Sync.leaveGroup(); toast('You left the group'); renderGroupPanel(); });
  });
  actions.appendChild(leave);
  body.appendChild(actions);
}
