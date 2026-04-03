/**
 * GrainCheck Service Worker
 *
 * Strategy:
 * - /assets/* (hashed by Vite) → cache-first (immutable, never re-fetched)
 * - Navigation & other → network-first with cache fallback
 * - Precache: only the app shell (/ and /index.html)
 *
 * Version management:
 * - Bump CACHE_VERSION on each release so the activate event cleans old caches.
 * - skipWaiting is NOT used — prevents mid-session asset mismatches.
 *   Instead, the new SW activates on next navigation.
 */
const CACHE_VERSION = 1;
const CACHE_NAME = `graincheck-v${CACHE_VERSION}`;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  // Do NOT call skipWaiting() — let the new SW wait until all tabs are closed.
  // This prevents serving stale JS/CSS from cache while new HTML references new hashes.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('graincheck-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Only handle same-origin requests
  if (url.origin !== self.location.origin) return;

  // Hashed assets (JS/CSS from Vite build) — cache-first, immutable
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // Icons and static assets — cache-first
  if (url.pathname.startsWith('/icons/') || url.pathname === '/favicon.svg') {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        });
      })
    );
    return;
  }

  // Navigation & app shell — network-first with cache fallback
  // This ensures users always get the latest HTML when online,
  // but can still use the app when offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request).then((cached) => {
          if (cached) return cached;
          // For navigation requests, fall back to cached index.html
          if (event.request.mode === 'navigate') {
            return caches.match('/index.html').then((fallback) =>
              fallback || new Response('Offline', { status: 503, statusText: 'Offline' })
            );
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
      })
  );
});
