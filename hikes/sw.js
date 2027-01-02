/*
  Keeps the page, the map and the font on the device, so everything works without signal.

  The page always opens from the saved copy, straight away. Each time it opens, a fresh set is fetched
  in the background and swapped in only once all of it has arrived, so changes show the next time.
  Nothing needs a version number. Add a file here when the page starts to use one.
*/
const CACHE = 'hikes-page', NOTICES = 'hikes-notices';
const FILES = ['./', 'style.css', 'route.js', 'outside.js', 'data.js', 'chart.js', 'live.js', 'app.js', 'map.json', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-mask.png', '../lib/overpass-latin.woff2', '../lib/overpass-latin-ext.woff2'];
const full = (f) => new URL(f, self.registration.scope).href, known = new Set(FILES.map(full));

const renew = async () => {
  const got = await Promise.all(FILES.map(async (f) => { const r = await fetch(full(f), { cache: 'no-cache' }); if (!r.ok) throw new Error(f + ' ' + r.status); return [full(f), r]; }));
  const cache = await caches.open(CACHE);
  await Promise.all(got.map(([url, r]) => cache.put(url, r)));
};

self.addEventListener('install', (e) => e.waitUntil(renew().then(() => self.skipWaiting())));

self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('hikes-') && n !== CACHE && n !== NOTICES).map((n) => caches.delete(n)))).then(() => self.clients.claim()),
));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  url.search = url.hash = '';

  // the newest notices if they come quickly, otherwise the last ones
  if (url.href === full('notices.json')) {
    e.respondWith((async () => {
      const cache = await caches.open(NOTICES);
      const late = new Promise((done, fail) => setTimeout(fail, 8000, new Error('slow')));
      try { const r = await Promise.race([fetch(url.href, { cache: 'no-cache' }), late]); if (!r.ok) throw new Error(r.status); await cache.put(url.href, r.clone()); return r; } catch { return (await cache.match(url.href)) || Response.error(); }
    })());
    return;
  }

  if (e.request.mode === 'navigate' && (url.href === full('./') || url.href === full('index.html'))) {
    e.respondWith(caches.match(full('./')).then((r) => r || fetch(e.request)));
    e.waitUntil(renew().catch(() => {}));
    return;
  }
  if (known.has(url.href)) e.respondWith(caches.match(url.href).then((r) => r || fetch(e.request)));
});
