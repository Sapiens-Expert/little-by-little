/* Little by Little: offline support. Network first, so updates arrive; the cache is the fallback. */
const CACHE = 'littlebylittle-3';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'ru/', 'ru/index.html', 'ru/manifest.webmanifest',
  'fonts/montserrat.woff', 'js/i18n.js', 'js/logic.js', 'js/store.js', 'js/art.js', 'js/app.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('littlebylittle-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })
        .then((hit) => hit || (request.mode === 'navigate'
          ? caches.match(new URL(request.url).pathname.includes('/ru') ? 'ru/index.html' : 'index.html')
          : Response.error())))
  );
});
