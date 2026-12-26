const CACHE_NAME = 'mhn-visual-sets-v7';
const APP_ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/hscroll.js',
  './js/engine.js',
  './js/optimizer.js',
  './js/optimizer.worker.js',
  './js/verification.js',
  './js/checkpoint.js',
  './manifest.json',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './data/meta-builds.json',
  './data/mhn-catalog.json',
  './data/sync-log.json',
  './data/phase5-audit-report.json',
  './data/checkpoint-index.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
  }
});
