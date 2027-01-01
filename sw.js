/* Keeps the whole app on the phone, so it opens with no network. Map tiles are kept by map.js, not here.
   Raise V with every change to any file in this folder. */
const V = 'bosla-4b';
const FILES = ['./', 'app.css', 'geo.js', 'trip.js', 'app.js', 'map.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'lib/maplibre-gl-csp.js', 'lib/maplibre-gl-csp-worker.js', 'lib/maplibre-gl.css', 'lib/mapbox-gl-rtl-text.js',
  'lib/plex-400.ttf', 'lib/plex-500.ttf', 'lib/plex-700.ttf', 'lib/inter-500.ttf', 'lib/inter-700.ttf'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('bosla-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  const page = e.request.mode === 'navigate';
  e.respondWith(caches.open(V).then(c => c.match(page ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
