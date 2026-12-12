/* Website only: keeps the app working offline. Books themselves live in IndexedDB, not here. */
const CACHE = 'book-reader-v1';
const OWN = ['./', 'app.css', 'store.js', 'docs.js', 'views.js', 'library.js', 'reader.js', 'notes.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const CDN = ['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'https://cdn.jsdelivr.net/npm/dompurify@3.5.0/dist/purify.min.js'];
const HOSTS = ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE); await c.addAll(OWN.map(u => new Request(u, { cache: 'reload' })));
  await Promise.allSettled(CDN.map(u => c.add(new Request(u, { mode: 'cors' })))); await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('book-reader-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) { // newest version first, saved copy when offline
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try { const r = await fetch(e.request, { cache: 'no-cache' }); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r; }
      catch (err) { const r = await c.match(e.request, { ignoreSearch: true }) || (e.request.mode === 'navigate' && await c.match('./')); if (r) return r; throw err; }
    })());
  } else if (HOSTS.includes(u.hostname)) { // versioned libraries and fonts: saved copy first
    e.respondWith((async () => {
      const c = await caches.open(CACHE), hit = await c.match(u.href); if (hit) return hit;
      const r = await fetch(u.href, { mode: 'cors', credentials: 'omit' }); if (r.ok) e.waitUntil(c.put(u.href, r.clone())); return r;
    })());
  }
});
