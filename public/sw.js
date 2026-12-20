// Fitbet service worker: keeps the app shell available offline.
// The API is always network-only, so balances and markets are never stale.
const VERSION = 'fitbet-v5';
// Relative to this file, so the app works at / and under a subpath like /fitbet/.
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'app.js',
  'ui.js',
  'api.js',
  'api-error.js',
  'local-api.js',
  'video.js',
  'shared/core.js',
  'shared/seed-data.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-64.png',
  'fonts/barlow-latin-400-normal.woff2',
  'fonts/barlow-latin-500-normal.woff2',
  'fonts/barlow-latin-600-normal.woff2',
  'fonts/barlow-condensed-latin-600-normal.woff2',
  'fonts/barlow-condensed-latin-700-normal.woff2',
  'fonts/barlow-condensed-latin-800-normal.woff2',
  'fonts/barlow-condensed-latin-800-italic.woff2',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache so a new version never installs old files.
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.includes('/media/')) return;

  // Network first, so a new version shows up on the next load; the cache
  // only answers when the network can't (offline, or a flaky connection).
  // 'no-cache' revalidates with the server (cheap when nothing changed) instead of
  // trusting the HTTP cache, which GitHub Pages sets to ten minutes.
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(event.request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request, { ignoreSearch: true });
        if (cached) return cached;
        if (event.request.mode === 'navigate') return caches.match(new URL('index.html', self.registration.scope));
        return Response.error();
      })
  );
});
