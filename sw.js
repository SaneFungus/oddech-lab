const CACHE_NAME = 'oddech-lab-cache-v17';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/constants.js',
  './js/utils.js',
  './js/state.js',
  './js/analytics.js',
  './js/backup.js',
  './js/audio.js',
  './js/ui-toast.js',
  './js/ui-start.js',
  './js/ui-lab.js',
  './js/ui-settings.js',
  './js/dev-notes.js',
  './js/app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './fonts/AtkinsonHyperlegibleNext-Latin.woff2',
  './fonts/AtkinsonHyperlegibleNext-LatinExt.woff2'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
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
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
