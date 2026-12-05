// XTactics - local operator profile. Lives only on this phone (no password, no server).
// Every item you create records your profile id + username so friends' maps can
// group what you send them under your name.
'use strict';

const COLORS = [
  ['Red', '#ef4444'], ['Blue', '#3b82f6'], ['Green', '#22c55e'], ['Amber', '#f59e0b'], ['Purple', '#a855f7']
];

let profile = Store.get(KEYS.profile, null);   // null until first-run setup is done

function hasProfile() { return !!(profile && profile.id && profile.username); }
function myName() { return hasProfile() ? profile.username : 'Unknown'; }
function myColor() { return hasProfile() ? profile.color : COLORS[0][1]; }

/** Display label: "Jordan (VIPER)" or "Jordan". */
function displayName(name, callsign) {
  return callsign ? name + ' (' + callsign + ')' : name;
}

function saveProfile(fields) {
  const isNew = !hasProfile();
  profile = Object.assign(profile || { id: uid('U'), created: Date.now(), color: COLORS[1][1] }, fields);
  profile.username = String(profile.username || '').trim().slice(0, 24);
  profile.callsign = String(profile.callsign || '').trim().slice(0, 16);
  Store.set(KEYS.profile, profile);
  if (isNew) claimLegacyItems();
  return profile;
}

/** Is this item mine? (ownerId match; older items fall back to the owner name.) */
function isMine(item) {
  if (!hasProfile() || !item) return false;
  if (item.ownerId) return item.ownerId === profile.id;
  return !item.src && (item.owner || '').toLowerCase() === profile.username.toLowerCase();
}

/** Fields stamped on everything I create. */
function ownerStamp() {
  return { owner: myName(), ownerId: hasProfile() ? profile.id : '', ts: Date.now(), upd: Date.now() };
}

// items made before the profile existed (e.g. while testing) become mine
function claimLegacyItems() {
  [pins, lines, tracks].forEach(list => list.forEach(it => {
    if (!it.src && !it.ownerId) { it.ownerId = profile.id; it.owner = profile.username; }
  }));
}

// ---------------------------------------------------------------- profile panel
function openProfile(firstRun) {
  const m = $('profile-modal');
  m.classList.toggle('first-run', !!firstRun);
  $('pf-name').value = hasProfile() ? profile.username : '';
  $('pf-call').value = hasProfile() ? profile.callsign || '' : '';
  $('pf-tags').checked = !!View.tags;
  $('pf-id').textContent = hasProfile() ? 'Device ID ' + profile.id : '';
  const row = $('pf-colors');
  row.textContent = '';
  let picked = hasProfile() ? profile.color : COLORS[1][1];
  COLORS.forEach(([n, hex]) => {
    const b = el('button', 'tk-swatch' + (hex === picked ? ' sel' : ''));
    b.style.background = hex;
    b.title = n;
    b.addEventListener('click', () => {
      picked = hex;
      m.dataset.color = hex;
      row.querySelectorAll('.tk-swatch').forEach(x => x.classList.toggle('sel', x === b));
    });
    row.appendChild(b);
  });
  m.dataset.color = picked;
  openModal('profile-modal', { locked: !!firstRun });
  setTimeout(() => $('pf-name').focus(), 50);
}

function submitProfile() {
  const name = $('pf-name').value.trim();
  if (!name) { toast('Pick a username first'); $('pf-name').focus(); return; }
  const first = !hasProfile();
  saveProfile({ username: name, callsign: $('pf-call').value, color: $('profile-modal').dataset.color || myColor() });
  View.tags = $('pf-tags').checked;
  saveView();
  closeModal('profile-modal');
  paintProfileBtn();
  refreshAllLabels();
  applyVisibility();
  toast(first ? 'Welcome, ' + profile.username + '. Tap the map to drop a pin.' : 'Profile saved');
  if (first) savePins();
  if (typeof Sync !== 'undefined') Sync.profileChanged();
}

function paintProfileBtn() {
  const b = $('user-btn');
  if (!b) return;
  const bl = b.querySelector('.bl');
  if (bl) bl.textContent = hasProfile() ? (profile.callsign || profile.username) : 'Profile';
}

function initProfile() {
  $('pf-save').addEventListener('click', submitProfile);
  $('pf-name').addEventListener('keydown', e => { if (e.key === 'Enter') submitProfile(); });
  paintProfileBtn();
  if (!hasProfile()) openProfile(true);
}
