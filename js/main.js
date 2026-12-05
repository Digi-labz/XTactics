// XTactics - start-up: load data, build the map, wire the top bar + menu.
// Load order (index.html): core -> map -> ui -> features -> main.
'use strict';

const APP_VERSION = '1.2.2';

// ---------------------------------------------------------------- menu (☰)
function toggleMenu() { $('menu').classList.toggle('hidden'); }
function closeMenu() { const m = $('menu'); if (m) m.classList.add('hidden'); }

function menuAction(id, fn) {
  $(id).addEventListener('click', () => { closeMenu(); fn(); });
}

// ---------------------------------------------------------------- first-use hint
let hintHidden = false;
function hideHint() { $('hint').classList.add('hidden'); hintHidden = true; }

function init() {
  loadPins();
  loadLines();
  loadTracks();
  loadRoute();

  initModals();
  initPhotos();
  initMap();
  pins.forEach(createMarker);
  renderAllLines();
  drawTracks();
  drawRoute();
  updateCount();

  initLines();
  initPen();
  initGps();
  initCompass();
  initGoToGrid();
  initShare();
  initEvents();
  initFileTransfer();
  initSettings();
  initProfile();
  paintGpsInfo();
  paintFilterBtn();

  // top bar
  $('menu-btn').addEventListener('click', e => { e.stopPropagation(); toggleMenu(); });
  $('layers-btn').addEventListener('click', openLayers);
  $('events-btn').addEventListener('click', openEventsList);
  // menu
  menuAction('labels-btn', toggleLabels);
  menuAction('route-btn', toggleRoute);
  menuAction('filter-btn', () => setFilter(View.filter === 'all' ? 'mine' : View.filter === 'mine' ? 'others' : 'all'));
  menuAction('paste-btn', openPaste);
  menuAction('group-btn', openGroup);
  menuAction('alerts-btn', () => openAlertList(true));
  menuAction('user-btn', () => openProfile(false));
  menuAction('settings-btn', openSettings);
  menuAction('clear-btn', clearAllPins);
  menuAction('tracks-btn', toggleTrackLines);
  $('route-btn').classList.toggle('on', !!routeData.on);
  $('tracks-btn').classList.toggle('on', View.showTracks !== false);
  $('ver').textContent = 'XTactics ' + APP_VERSION;
  document.addEventListener('click', e => { if (!e.target.closest('#menu, #menu-btn')) closeMenu(); });

  if (pins.length) hideHint();
  setTimeout(() => { if (!hintHidden) hideHint(); }, 9000);
}

init();
