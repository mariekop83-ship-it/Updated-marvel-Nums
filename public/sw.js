/* Marvel Nums service worker: makes the installed app open instantly and show a friendly page offline.
   It never caches /api requests, so balances, orders and OTP codes are always live. */
const VERSION = 'v2';
const SHELL = `mn-shell-${VERSION}`;
const ASSETS = `mn-assets-${VERSION}`;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/icon-192.png', '/favicon.svg'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => ![SHELL, ASSETS].includes(k)).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Pages: network first so updates arrive instantly, cached shell when offline.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        const copy = res.clone();
        caches.open(SHELL).then(c => c.put('/', copy));
        return res;
      }).catch(() => caches.match('/').then(r => r || new Response('You are offline. Please reconnect and try again.', { status: 503, headers: { 'Content-Type': 'text/plain' } })))
    );
    return;
  }

  // Built files and images: serve from cache instantly, refresh in the background.
  if (url.pathname.startsWith('/assets/') || /\.(png|svg|webp|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(ASSETS).then(cache =>
        cache.match(req).then(hit => {
          const fresh = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
          return hit || fresh;
        })
      )
    );
  }
});
