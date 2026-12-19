// Service worker: makes Dope Cook installable and usable offline.
//  - App files (HTML/CSS/JS/fonts/icons): network first, so updates show up straight away;
//    the saved copy is used when offline.
//  - Photos: saved on first view (a photo URL never changes content), so they show offline.
//  - Other API calls are never cached here; recipe data is already kept by the app itself.
const SHELL = 'dc-shell-v1';
const PHOTOS = 'dc-photos-v1';
const PRECACHE = [
  '/', '/index.html', '/css/style.css', '/manifest.webmanifest',
  '/fonts/barrio-latin-400-normal.woff2', '/fonts/space-mono-latin-400-normal.woff2',
  '/fonts/space-mono-latin-700-normal.woff2', '/fonts/orbitron-latin-700-normal.woff2',
  '/icons/icon-192.png'
];
const MAX_PHOTOS = 200;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (![SHELL, PHOTOS].includes(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const isPhoto = (url) => /^\/api\/(photos|recipe-photos)\//.test(url.pathname);

async function networkFirst(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (request.mode === 'navigate') return (await cache.match('/index.html')) || Response.error();
    return Response.error();
  }
}

async function photoCacheFirst(request) {
  const cache = await caches.open(PHOTOS);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - MAX_PHOTOS))) await cache.delete(old);
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPhoto(url)) { event.respondWith(photoCacheFirst(request)); return; }
  if (url.pathname.startsWith('/api/')) return; // live data: let the app handle it
  event.respondWith(networkFirst(request));
});
