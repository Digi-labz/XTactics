// XTactics - Settings panel: sharing mode (links default / Google Drive sync),
// auto-sync toggle, 10-min GPS sharing option, link page, SMS.
'use strict';

function openSettings() {
  $('st-mode-links').checked = Settings.mode !== 'google';
  $('st-mode-gd').checked = Settings.mode === 'google';
  $('st-gd-url').value = Settings.gdUrl || '';
  $('st-gd-auto').checked = Settings.autoSync === true;
  $('st-gd-loc').checked = Settings.shareLoc === true;
  $('st-gd-status').textContent = (typeof Sync !== 'undefined' && Sync.status) || 'Off';
  $('st-link').value = Settings.linkHost || '';
  $('st-sms').value = Settings.smsSep || ',';
  paintSettingsMode();
  openModal('settings-modal');
}

function paintSettingsMode() {
  $('st-gd-box').classList.toggle('hidden', !$('st-mode-gd').checked);
}

async function saveSettingsPanel() {
  const wasMode = Settings.mode;
  const wasUrl = Settings.gdUrl;
  const wasShareLoc = !!Settings.shareLoc;
  Settings.mode = $('st-mode-gd').checked ? 'google' : 'links';
  Settings.gdUrl = $('st-gd-url').value.trim();
  Settings.autoSync = $('st-gd-auto').checked;
  Settings.shareLoc = $('st-gd-loc').checked;
  const host = $('st-link').value.trim();
  Settings.linkHost = /^https:\/\//i.test(host) ? host : '';
  if (host && !Settings.linkHost) toast('Link page must start with https:// - ignored');
  Settings.smsSep = $('st-sms').value === ';' ? ';' : ',';
  saveSettings();

  if (Settings.mode === 'google') {
    if (wasMode !== 'google' || wasUrl !== Settings.gdUrl || !Sync.active()) {
      const ok = await Sync.start();
      toast(ok ? 'Google Drive sync connected' : 'Google Drive: ' + Sync.status, 5000);
      if (!ok) return;   // keep the panel open to fix URL
    } else {
      Sync.applyAutoSync();
      if (Settings.shareLoc && !wasShareLoc) {
        Sync.applyLocationSharing(true);
      } else if (!Settings.shareLoc && wasShareLoc) {
        Sync.applyLocationSharing(false);
        Sync.clearSharedLocation();
      }
      Sync.okStatus(Settings.autoSync ? 'Auto-sync ON' : 'Manual sync');
      toast('Settings saved');
    }
  } else if (wasMode === 'google') {
    if (wasShareLoc) await Sync.clearSharedLocation().catch(() => {});
    Sync.stop();
    Sync.setStatus('Off (links only)');
    toast('Links-only mode');
  } else {
    toast('Settings saved');
  }
  closeModal('settings-modal');
  paintModeBadge();
}

function paintModeBadge() {
  const b = $('mode-badge');
  if (!b) return;
  const on = Settings.mode === 'google' && typeof Sync !== 'undefined' && Sync.active();
  b.textContent = on ? 'SYNC' : '';
  b.classList.toggle('hidden', !on);
  b.classList.toggle('manual', on && Settings.autoSync !== true);
}

function initSettings() {
  $('st-mode-links').addEventListener('change', paintSettingsMode);
  $('st-mode-gd').addEventListener('change', paintSettingsMode);
  $('st-save').addEventListener('click', saveSettingsPanel);
  paintModeBadge();
  if (Settings.mode === 'google' && hasProfile()) Sync.start();
}
