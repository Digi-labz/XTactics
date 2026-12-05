// XTactics - important events.
// An event is a pin with pin.ev = {title, details, at (ms), resp: {profileId: {n, s, note, t}}}.
//  * countdown on the pin label + in the popup, reminders (phone notifications) set per phone
//  * Alert list: people from your contacts (or typed numbers). ALERT opens your SMS app with
//    all of them + a message containing a Google Maps link (works without the app) and the
//    XTactics link (opens the app and zooms to the event). You press send - never automatic.
//  * Respond: Going / On my way / Can't + note. Links mode: makes a reply link to send back.
'use strict';

const RESP = { going: 'Going', omw: 'On my way', cant: "Can't make it" };
const REMIND_OPTS = [[0, 'At start'], [10, '10 min before'], [60, '1 hour before'], [1440, '1 day before']];

// reminders are local to this phone: {eventUid: {mins: [..], ids: [..]}}
let reminders = Store.get('xt.reminders.v1', {});
function saveReminders() { Store.set('xt.reminders.v1', reminders); }
let alertList = Store.get(KEYS.alerts, []);
function saveAlertList() { Store.set(KEYS.alerts, alertList); }

function eventPins() { return pins.filter(p => p.ev); }

function fmtWhen(ts) {
  return ts ? new Date(ts).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No time set';
}

// ---------------------------------------------------------------- popup section
function buildEventSection(pin) {
  const ev = pin.ev;
  const box = el('div', 'xt-ev');
  const head = el('div', 'xt-ev-head');
  head.innerHTML = TK_ICON.flag + '<span>EVENT</span>';
  if (pin.src) head.appendChild(el('span', 'xt-ev-from', 'from ' + pin.owner));
  box.appendChild(head);
  box.appendChild(el('div', 'xt-ev-title', ev.title || pin.name));
  const when = el('div', 'xt-ev-when', fmtWhen(ev.at));
  box.appendChild(when);
  if (ev.at) {
    const cd = el('div', 'xt-ev-cd', fmtCountdown(ev.at));
    cd.dataset.cd = ev.at;
    box.appendChild(cd);
  }
  if (ev.details) box.appendChild(el('div', 'xt-ev-details', ev.details));

  // responses
  const rs = Object.entries(ev.resp || {});
  if (rs.length) {
    const tally = {};
    rs.forEach(([, r]) => { tally[r.s] = (tally[r.s] || 0) + 1; });
    box.appendChild(el('div', 'xt-ev-tally', Object.keys(RESP).filter(k => tally[k]).map(k => RESP[k] + ' ' + tally[k]).join(' \u00b7 ')));
    const list = el('div', 'xt-ev-resp');
    rs.sort((a, b) => (b[1].t || 0) - (a[1].t || 0)).forEach(([id, r]) => {
      const row = el('div', 'xt-resp-row s-' + r.s);
      row.appendChild(el('span', 'who', (hasProfile() && id === profile.id ? 'You' : r.n || '?')));
      row.appendChild(el('span', 'st', RESP[r.s] || r.s));
      if (r.note) row.appendChild(el('span', 'nt', r.note));
      list.appendChild(row);
    });
    box.appendChild(list);
  }

  const n = (reminders[pin.uid] && reminders[pin.uid].mins.length) || 0;
  const acts = el('div', 'pin-actions xt-ev-acts');
  acts.appendChild(iconBtn('alert', 'ALERT', 'xt-danger', () => openAlertSend(pin)));
  acts.appendChild(iconBtn('reply', 'Respond', '', () => openRespond(pin)));
  acts.appendChild(iconBtn('bell', n ? 'Reminders (' + n + ')' : 'Reminders', '', () => openEventEditor(pin, true)));
  box.appendChild(acts);
  return box;
}

// ---------------------------------------------------------------- editor
let editingPin = null;

function toLocalInput(ts) {
  const d = new Date(ts);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function openEventEditor(pin, remindersOnly) {
  editingPin = pin;
  map.closePopup();
  const ev = pin.ev || {};
  const mine = !pin.src;
  $('ev-head').textContent = pin.ev ? (remindersOnly ? 'REMINDERS' : 'EDIT EVENT') : 'NEW EVENT';
  $('ev-title').value = ev.title || (pin.name && !/^Pin \d+$/.test(pin.name) ? pin.name : '');
  $('ev-details').value = ev.details || '';
  $('ev-at').value = toLocalInput(ev.at || (Date.now() + 3600e3));
  // received events: only the reminders are yours to change
  ['ev-title', 'ev-details', 'ev-at'].forEach(id => { $(id).disabled = !mine; });
  $('ev-quick').classList.toggle('hidden', !mine);
  $('ev-remove').classList.toggle('hidden', !(mine && pin.ev));
  const r = reminders[pin.uid] ? reminders[pin.uid].mins : (pin.ev ? [] : [0, 10]);
  const box = $('ev-remind');
  box.textContent = '';
  REMIND_OPTS.forEach(([mins, label]) => {
    const lb = el('label', 'xt-check');
    const cb = el('input'); cb.type = 'checkbox'; cb.value = mins; cb.checked = r.includes(mins);
    lb.append(cb, el('span', 'xt-check-txt', label));
    box.appendChild(lb);
  });
  openModal('ev-modal');
}

function quickTime(mins) {
  const base = mins === 'tomorrow' ? (new Date($('ev-at').value).getTime() || Date.now()) + 86400e3 : Date.now() + mins * 60e3;
  $('ev-at').value = toLocalInput(base);
}

async function saveEvent() {
  const pin = editingPin;
  if (!pin) return;
  if (!pin.src) {
    const at = new Date($('ev-at').value).getTime();
    const title = $('ev-title').value.trim() || pin.name || 'Event';
    pin.ev = Object.assign(pin.ev || { resp: {} }, { title, details: $('ev-details').value.trim(), at: isFinite(at) ? at : null });
    pin.name = title;
    touch(pin);
    savePins();
    repaintPin(pin);
  }
  const mins = Array.from($('ev-remind').querySelectorAll('input:checked')).map(c => +c.value);
  closeModal('ev-modal');
  await setEventReminders(pin, mins);
  openPinPopup(pin);
}

function removeEvent() {
  const pin = editingPin;
  if (!pin || !pin.ev || !window.confirm('Turn "' + pin.ev.title + '" back into a normal pin?')) return;
  cancelEventReminders(pin);
  delete pin.ev;
  touch(pin);
  savePins();
  repaintPin(pin);
  closeModal('ev-modal');
}

// ---------------------------------------------------------------- reminders (local notifications)
function notifId(u, mins) {
  let h = 0;
  const s = u + ':' + mins;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 2000000000 + 1;
}

async function ensureNotifyPermission() {
  const N = cap('LocalNotifications');
  if (!N) return false;
  try {
    let p = await N.checkPermissions();
    if (p.display !== 'granted') p = await N.requestPermissions();
    return p.display === 'granted';
  } catch (e) { return false; }
}

async function setEventReminders(pin, mins) {
  cancelEventReminders(pin);
  if (!mins.length || !pin.ev || !pin.ev.at) { delete reminders[pin.uid]; saveReminders(); refreshPopup(pin); return; }
  const future = mins.filter(m => pin.ev.at - m * 60e3 > Date.now());
  reminders[pin.uid] = { mins, ids: [] };
  const N = cap('LocalNotifications');
  if (N && future.length) {
    if (!(await ensureNotifyPermission())) {
      toast('Notifications are off for XTactics - turn them on in Android settings, or reminders only pop up while the app is open', 5000);
    } else {
      const list = future.map(m => ({
        id: notifId(pin.uid, m),
        title: (m ? 'In ' + (m >= 1440 ? m / 1440 + ' day' : m >= 60 ? m / 60 + ' hour' : m + ' min') + ': ' : 'NOW: ') + pin.ev.title,
        body: fmtWhen(pin.ev.at) + (pin.ev.details ? ' \u00b7 ' + pin.ev.details.slice(0, 80) : ''),
        schedule: { at: new Date(pin.ev.at - m * 60e3), allowWhileIdle: true },
        extra: { uid: pin.uid }
      }));
      try {
        await N.schedule({ notifications: list });
        reminders[pin.uid].ids = list.map(x => x.id);
        toast(plural(list.length, 'reminder') + ' set');
      } catch (e) { toast('Could not set reminders: ' + (e && e.message ? e.message : e)); }
    }
  } else if (future.length) {
    toast(plural(future.length, 'reminder') + ' set (shows while the app is open)');
  }
  saveReminders();
  refreshPopup(pin);
}

function cancelEventReminders(pin) {
  const r = reminders[pin.uid];
  const N = cap('LocalNotifications');
  if (r && r.ids && r.ids.length && N) N.cancel({ notifications: r.ids.map(id => ({ id })) }).catch(() => {});
  if (r) r.ids = [];
}

// in-app fallback + live countdowns
const firedReminders = new Set();
function tickEvents() {
  const now = Date.now();
  document.querySelectorAll('[data-cd]').forEach(e => { e.textContent = fmtCountdown(+e.dataset.cd, now); e.classList.toggle('past', +e.dataset.cd < now); });
  eventPins().forEach(p => {
    const r = reminders[p.uid];
    if (!r || !p.ev.at) return;
    r.mins.forEach(m => {
      const at = p.ev.at - m * 60e3, key = p.uid + ':' + m;
      if (now >= at && now - at < 60e3 && !firedReminders.has(key)) {
        firedReminders.add(key);
        toast('\u26a0 ' + p.ev.title + (m ? ' in ' + m + ' min' : ' is NOW'), 6000);
        try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
      }
    });
  });
}
function refreshEventTimers() { eventPins().forEach(updateLabel); }

// ---------------------------------------------------------------- respond
let respondPin = null, respondStatus = 'going';
function openRespond(pin) {
  respondPin = pin;
  map.closePopup();
  const mineR = pin.ev.resp && hasProfile() ? pin.ev.resp[profile.id] : null;
  respondStatus = mineR ? mineR.s : 'going';
  $('rs-title').textContent = pin.ev.title + ' \u00b7 ' + fmtWhen(pin.ev.at);
  $('rs-note').value = mineR ? mineR.note || '' : '';
  paintRespond();
  $('rs-send').textContent = pin.src && Settings.mode !== 'google' ? 'Save + send reply' : 'Save response';
  openModal('resp-modal');
}
function paintRespond() {
  document.querySelectorAll('#rs-opts button').forEach(b => b.classList.toggle('on', b.dataset.s === respondStatus));
}

async function sendRespond() {
  const pin = respondPin;
  if (!pin) return;
  const r = { n: displayName(profile.username, profile.callsign), s: respondStatus, note: $('rs-note').value.trim().slice(0, 140), t: Date.now() };
  pin.ev.resp = pin.ev.resp || {};
  pin.ev.resp[profile.id] = r;
  savePins();
  closeModal('resp-modal');
  if (typeof Sync !== 'undefined' && Sync.active()) Sync.pushResponse(pin, r);
  if (pin.src && Settings.mode !== 'google') {
    // links mode: send the reply back to whoever made the event
    const tok = await encodeToken({ v: 1, k: 'resp', f: fromInfo(), at: Date.now(), r: { e: pin.uid, s: r.s, nt: r.note, t: r.t } });
    const msg = 'XTactics reply to "' + pin.ev.title + '": ' + RESP[r.s] + (r.note ? ' - ' + r.note : '') +
      '\nTap to record it on your map: ' + makeLink(tok);
    await shareText('Reply to ' + pin.owner, msg);
  } else toast('Response saved');
  openPinPopup(pin);
}

function applyResponsePayload(pl) {
  const r = pl.r || {};
  const pin = findPinByUid(r.e);
  const who = pl.f ? displayName(pl.f.n || '?', pl.f.c) : '?';
  if (!pin || !pin.ev) { toast(who + ' replied to an event that is not on your map'); return; }
  pin.ev.resp = pin.ev.resp || {};
  const prev = pin.ev.resp[pl.f.i];
  if (!prev || (prev.t || 0) < (r.t || 0)) pin.ev.resp[pl.f.i] = { n: who, s: r.s in RESP ? r.s : 'going', note: String(r.nt || '').slice(0, 140), t: r.t || Date.now() };
  touch(pin);
  savePins();
  map.setView([pin.lat, pin.lng], Math.max(map.getZoom(), 16));
  setTimeout(() => openPinPopup(pin), 300);
  toast(who + ': ' + (RESP[r.s] || r.s) + (r.nt ? ' - ' + r.nt : ''), 5000);
}

// ---------------------------------------------------------------- alert list
function cleanPhone(s) { return String(s || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, ''); }

function renderAlertList() {
  const box = $('al-list');
  box.textContent = '';
  if (!alertList.length) box.appendChild(el('div', 'am-empty', 'Nobody yet. Add people from your contacts or type a number.'));
  alertList.forEach((c, i) => {
    const row = el('div', 'xt-user-row');
    const info = el('div', 'xt-user-info');
    info.append(el('div', 'nm', c.name || c.phone), el('div', 'ct', c.phone));
    const rm = el('button', 'xt-mini danger', '\u2715');
    rm.addEventListener('click', () => { alertList.splice(i, 1); saveAlertList(); renderAlertList(); });
    row.append(info, rm);
    box.appendChild(row);
  });
  $('al-count').textContent = alertList.length ? '(' + alertList.length + ')' : '';
}

function addAlertContact(name, phone) {
  phone = cleanPhone(phone);
  if (phone.replace('+', '').length < 3) { toast('That number looks too short'); return false; }
  if (alertList.some(c => c.phone === phone)) { toast('Already on your list'); return false; }
  alertList.push({ name: String(name || '').trim().slice(0, 40), phone });
  saveAlertList();
  renderAlertList();
  return true;
}

function showContactsDenied() {
  const box = $('al-perm');
  if (box) box.classList.remove('hidden');
  $('al-phone').focus();
}

async function pickFromContacts() {
  const C = cap('Contacts');
  if (!C) { toast('Contacts are only available in the phone app - type the number below'); $('al-phone').focus(); return; }
  try {
    // Always request when not already granted so Android shows the system prompt
    // (the plugin alias needs BOTH READ_CONTACTS and WRITE_CONTACTS in the manifest).
    let perm = { contacts: 'prompt' };
    try { if (C.checkPermissions) perm = await C.checkPermissions(); } catch (e) {}
    if (perm.contacts !== 'granted' && perm.contacts !== 'limited') {
      perm = await C.requestPermissions();
    }
    if (perm.contacts !== 'granted' && perm.contacts !== 'limited') {
      showContactsDenied();
      toast('Contacts permission is off. Open app settings to turn it on, or type a number below.', 5000);
      return;
    }
    const box = $('al-perm');
    if (box) box.classList.add('hidden');
    const res = await C.pickContact({ projection: { name: true, phones: true } });
    const c = res && res.contact;
    if (!c) return;
    const phones = (c.phones || []).filter(p => p && p.number);
    if (!phones.length) { toast('That contact has no phone number'); return; }
    const best = phones.find(p => p.type === 'mobile') || phones.find(p => p.isPrimary) || phones[0];
    const nm = c.name ? (c.name.display || [c.name.given, c.name.family].filter(Boolean).join(' ')) : '';
    if (addAlertContact(nm, best.number)) toast('Added ' + (nm || best.number) + (phones.length > 1 ? ' (' + (best.type || 'first') + ' number)' : ''));
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/cancel/i.test(msg)) return;
    if (/Permission is required|Missing the following permissions|not declared/i.test(msg)) {
      showContactsDenied();
      toast('Contacts permission is off. Open app settings to turn it on, or type a number below.', 5000);
      return;
    }
    toast('Could not open contacts: ' + msg);
  }
}

function openAlertList(fromMenu) { if (fromMenu) alertReturn = false; renderAlertList(); openModal('alist-modal'); }

// ---------------------------------------------------------------- ALERT: SMS composer
let alertPin = null;
let alertReturn = false;   // came to the list from the ALERT panel -> go back there

async function eventMessage(pin) {
  const tok = await encodeToken(buildPayload({ pins: [pin], focus: pin.uid, noTomb: true }));
  const ev = pin.ev;
  return '\u26a0 XTACTICS ALERT: ' + ev.title + '\n' +
    'When: ' + fmtWhen(ev.at) + (ev.at && ev.at > Date.now() ? ' (' + fmtCountdown(ev.at) + ')' : '') + '\n' +
    (ev.details ? ev.details + '\n' : '') +
    'Map: ' + mapsLink(pin.lat, pin.lng) + '\n' +
    'Open in XTactics: ' + makeLink(tok) + '\n' +
    '- ' + displayName(profile.username, profile.callsign);
}

async function openAlertSend(pin) {
  alertPin = pin;
  map.closePopup();
  $('as-title').textContent = pin.ev.title + ' \u00b7 ' + fmtWhen(pin.ev.at);
  const box = $('as-to');
  box.textContent = '';
  if (!alertList.length) box.appendChild(el('div', 'am-empty', 'Your alert list is empty - tap Edit list to add people.'));
  alertList.forEach(c => {
    const lb = el('label', 'xt-check');
    const cb = el('input'); cb.type = 'checkbox'; cb.checked = true; cb.value = c.phone;
    lb.append(cb, el('span', 'xt-check-txt', c.name || c.phone), el('span', 'ct', c.phone));
    box.appendChild(lb);
  });
  $('as-msg').value = 'Building message...';
  openModal('alert-modal');
  $('as-msg').value = await eventMessage(pin);
  markShared({ pins: [pin] });
}

function smsUrl(numbers, body) {
  return 'sms:' + numbers.join(Settings.smsSep || ',') + '?body=' + encodeURIComponent(body);
}

function sendAlertSms() {
  const nums = Array.from($('as-to').querySelectorAll('input:checked')).map(c => c.value);
  if (!nums.length) { toast('Pick at least one person (or use Share)'); return; }
  closeModal('alert-modal');
  toast('Opening your messages app - check it and press send');
  openExternal(smsUrl(nums, $('as-msg').value));
}

function initEvents() {
  $('ev-save').addEventListener('click', saveEvent);
  $('ev-remove').addEventListener('click', removeEvent);
  document.querySelectorAll('#ev-quick button').forEach(b => b.addEventListener('click', () =>
    quickTime(b.dataset.q === 'tomorrow' ? 'tomorrow' : +b.dataset.q)));
  document.querySelectorAll('#rs-opts button').forEach(b => b.addEventListener('click', () => { respondStatus = b.dataset.s; paintRespond(); }));
  $('rs-send').addEventListener('click', sendRespond);
  $('al-pick').addEventListener('click', pickFromContacts);
  $('al-settings').addEventListener('click', openAppSettings);
  $('al-add').addEventListener('click', () => {
    if (addAlertContact($('al-name').value, $('al-phone').value)) { $('al-name').value = ''; $('al-phone').value = ''; }
  });
  $('as-send').addEventListener('click', sendAlertSms);
  $('as-share').addEventListener('click', () => { closeModal('alert-modal'); shareText('Send alert to...', $('as-msg').value); });
  $('as-edit').addEventListener('click', () => { alertReturn = true; openAlertList(); });
  $('al-done').addEventListener('click', () => {
    closeModal('alist-modal');
    if (alertReturn && alertPin) openAlertSend(alertPin);
    alertReturn = false;
  });
  setInterval(tickEvents, 1000);
  setInterval(refreshEventTimers, 30000);
  const N = cap('LocalNotifications');
  if (N) N.addListener('localNotificationActionPerformed', a => {
    const u = a && a.notification && a.notification.extra && a.notification.extra.uid;
    const p = u && findPinByUid(u);
    if (p) { map.setView([p.lat, p.lng], 17); setTimeout(() => openPinPopup(p), 300); }
  });
}

// ---------------------------------------------------------------- events list
function openEventsList() {
  const box = $('evl-list');
  box.textContent = '';
  const evs = eventPins().filter(itemVisible).sort((a, b) => (a.ev.at || 9e15) - (b.ev.at || 9e15));
  if (!evs.length) box.appendChild(el('div', 'am-empty', 'No events. Open any pin and tap Make event.'));
  const now = Date.now();
  evs.forEach(p => {
    const row = el('button', 'xt-ev-row' + (p.ev.at && p.ev.at < now ? ' past' : ''));
    row.append(el('span', 'nm', p.ev.title), el('span', 'ct', fmtWhen(p.ev.at) + (p.src ? ' \u00b7 ' + p.owner : '')));
    const cd = el('span', 'cd', p.ev.at ? fmtCountdown(p.ev.at) : '');
    if (p.ev.at) cd.dataset.cd = p.ev.at;
    row.appendChild(cd);
    row.addEventListener('click', () => { closeModal('events-modal'); map.setView([p.lat, p.lng], 17); setTimeout(() => openPinPopup(p), 300); });
    box.appendChild(row);
  });
  openModal('events-modal');
}
