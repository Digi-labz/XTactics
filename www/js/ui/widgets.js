// XTactics - reusable UI pieces: modals, popup sections (messages, photos), lightbox.
'use strict';

// Inline SVG UI icons (offline, no remote assets)
const TK_ICON = {
  sat: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-3 3.2-3 13.8 0 17M12 3.5c3 3.2 3 13.8 0 17"/></svg>',
  topo: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 19l6-10 4 6 2.5-3.5 6.5 7.5z"/><path d="M8.5 9l1.5-2.5"/></svg>',
  camera: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8h4l1.5-2.5h6L16.5 8h4v11h-17z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>',
  extend: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18c4 0 4-12 8-12"/><circle cx="4" cy="18" r="2"/><path d="M15 4h6v6"/><path d="M12 12l9-8"/></svg>',
  share: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-3 3.2-3 13.8 0 17M12 3.5c3 3.2 3 13.8 0 17"/></svg>',
  flag: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4.5M12 17.5v.5"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>',
  reply: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/></svg>',
  map: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>',
  unlock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 7.6-1.7"/></svg>'
};

/** Icon + label button used in popups. */
function iconBtn(icon, label, cls, onClick) {
  const b = el('button', cls || '');
  b.innerHTML = (TK_ICON[icon] || '') + '<span>' + esc(label) + '</span>';
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

/** Labelled row ("COLOR", "MESSAGES"...) used by every popup. */
function sectionRow(label) {
  const row = el('div', 'tk-row');
  row.appendChild(el('span', 'tk-lbl', label));
  return row;
}

// ---------------------------------------------------------------- modals
// One dark backdrop (#modal-back) shared by every .xt-modal panel.
const openModals = [];
let lockedModal = null;   // first-run profile can't be dismissed

function openModal(id, opts) {
  const m = $(id);
  if (!m) return;
  openModals.filter(x => x !== id).forEach(x => $(x).classList.add('hidden'));
  openModals.length = 0;
  openModals.push(id);
  lockedModal = opts && opts.locked ? id : null;
  m.classList.remove('hidden');
  $('modal-back').classList.remove('hidden');
  closeMenu();
}
function closeModal(id) {
  const ids = id ? [id] : openModals.slice();
  ids.forEach(x => { const m = $(x); if (m) m.classList.add('hidden'); });
  for (let i = openModals.length - 1; i >= 0; i--) if (ids.includes(openModals[i])) openModals.splice(i, 1);
  if (lockedModal && ids.includes(lockedModal)) lockedModal = null;
  if (!openModals.length) $('modal-back').classList.add('hidden');
}
function initModals() {
  $('modal-back').addEventListener('click', () => { if (!lockedModal) closeModal(); });
  document.querySelectorAll('.xt-modal [data-close]').forEach(b =>
    b.addEventListener('click', () => closeModal(b.closest('.xt-modal').id)));
}

// ---------------------------------------------------------------- messages section
/** Message list + add box for any item with a msgs array. */
function buildMsgSection(obj, onSave, onRefresh) {
  const wrap = sectionRow('MESSAGES' + (obj.msgs.length ? ' (' + obj.msgs.length + ')' : ''));
  if (obj.msgs.length) {
    const list = el('div', 'pin-msgs');
    obj.msgs.slice().sort((a, b) => b.t - a.t).forEach(m => {
      const item = el('div', 'msg-item');
      const body = el('div', 'msg-body');
      body.appendChild(el('div', 'msg-text', m.text));
      body.appendChild(el('div', 'msg-date', new Date(m.t).toLocaleString() + (m.by ? ' \u00b7 ' + m.by : '')));
      const rm = el('button', 'rm', '\u2715');
      rm.title = 'Delete message';
      rm.addEventListener('click', () => {
        obj.msgs = obj.msgs.filter(x => x !== m);
        onSave(); onRefresh();
      });
      item.append(body, rm);
      list.appendChild(item);
    });
    wrap.appendChild(list);
  }
  const add = el('div', 'msg-add');
  const inp = el('input');
  inp.placeholder = 'Type a message...';
  const btn = el('button', '', 'Add');
  function doIt() {
    const v = inp.value.trim();
    if (!v) return;
    obj.msgs.push({ t: Date.now(), text: v, by: myName() });
    obj.upd = Date.now();
    onSave(); onRefresh();
  }
  btn.addEventListener('click', doIt);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') doIt(); });
  add.append(inp, btn);
  wrap.appendChild(add);
  return wrap;
}

// ---------------------------------------------------------------- photos
/** Photo grid for any item with a photos array (null when there are none). */
function buildPhotoSection(obj, onSave, onRefresh) {
  if (!obj.photos || !obj.photos.length) return null;
  const grid = el('div', 'pin-photos');
  obj.photos.forEach((src, i) => {
    const w = el('div', 'ph');
    const img = el('img');
    img.src = src;
    img.addEventListener('click', () => showPhoto(src));
    const rm = el('button', 'rm', '\u2715');
    rm.title = 'Remove photo';
    rm.addEventListener('click', () => { obj.photos.splice(i, 1); onSave(); onRefresh(); });
    w.append(img, rm);
    grid.appendChild(w);
  });
  return grid;
}

// One hidden <input type=file>; the caller says what the photos are for.
let photoTarget = null;   // { obj, save, refresh }
function pickPhotos(obj, onSave, onRefresh) {
  photoTarget = { obj, save: onSave, refresh: onRefresh };
  const inp = $('photo-input');
  inp.value = '';
  inp.click();
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const MAX = 900;
      const sc = Math.min(1, MAX / Math.max(img.width, img.height));
      const c = el('canvas');
      c.width = Math.max(1, Math.round(img.width * sc));
      c.height = Math.max(1, Math.round(img.height * sc));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      try { resolve(c.toDataURL('image/jpeg', 0.72)); } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('could not read image')); };
    img.src = url;
  });
}

function showPhoto(src) {
  const lb = $('lightbox');
  lb.querySelector('img').src = src;
  lb.classList.remove('hidden');
}

function initPhotos() {
  const inp = $('photo-input');
  inp.addEventListener('change', async () => {
    const t = photoTarget;
    const files = Array.from(inp.files || []);
    if (!t || !files.length) return;
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      try {
        t.obj.photos.push(await compressImage(f));
        if (!t.save()) { t.obj.photos.pop(); break; }
      } catch (e) { window.alert('Could not add: ' + f.name); }
    }
    t.refresh();
  });
  $('lightbox').addEventListener('click', () => $('lightbox').classList.add('hidden'));
}
