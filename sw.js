// XTactics PWA Service Worker — caches app shell for instant loading & offline use on iPhone / browsers.
// Map tiles, Google Drive sync, and elevation APIs always go straight to the network.
'use strict';

const CACHE_NAME = 'xtactics-v1.2.2-pwa';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './leaflet/leaflet.css',
  './leaflet/leaflet.js',
  './vendor/qrcode.js',
  './vendor/mgrs.js',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/sfx/vertex.wav',
  './assets/sfx/line_done.wav',
  './js/core/util.js',
  './js/core/grid.js',
  './js/core/storage.js',
  './js/core/profile.js',
  './js/map/icons.js',
  './js/map/map.js',
  './js/ui/widgets.js',
  './js/features/layers.js',
  './js/features/pins.js',
  './js/features/route.js',
  './js/features/gps.js',
  './js/features/compass.js',
  './js/features/gotagrid.js',
  './js/features/lines.js',
  './js/features/pen.js',
  './js/features/events.js',
  './js/features/share.js',
  './js/features/filetransfer.js',
  './js/features/sync-google.js',
  './js/features/group.js',
  './js/features/settings.js',
  './js/main.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only cache same-origin app shell files; external tiles, Google Drive sync, and elevation APIs stay live
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(req).then(cached => {
      const fresh = fetch(req).then(resp => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then(c => c.put(req, copy));
        }
        return resp;
      }).catch(() => cached);
      return cached || fresh;
    })
  );
});
