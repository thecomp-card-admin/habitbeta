/* sw.js — offline cache for the Habit & Task Tracker.
 * Bump the version in CACHE_VERSION on every release (keep it in step with APP_VERSION in index.html).
 * index.html, game.js and config.js are network-first so updates show up on the next launch with connectivity
 * (all three revalidate past the HTTP cache, so index.html and game.js never mix releases); everything else is cache-first.
 * Requests to other origins (Supabase, the Anthropic API) are never touched.
 * CACHE_PREFIX keeps this app's caches apart from the beta's ('habits-beta-v'): both live on the same
 * github.io origin, so each worker only ever deletes its own old caches.
 */
const CACHE_PREFIX = 'habits-beta-v';
const CACHE_VERSION = CACHE_PREFIX + '1.5.1';
// CORE must all load or the update waits; EXTRA (icons) is cached when it can be, so a missing icon never
// stops the worker installing (1.3.0 shipped without icons/, and the whole offline cache failed with it).
const CORE = ['./', './index.html', './game.js', './config.js', './manifest.webmanifest'];
const EXTRA = ['./icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-512-maskable.png'];
const NETWORK_FIRST = new Set(['./', './index.html', './game.js', './config.js']);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_VERSION)
    // cache: 'reload' so a new worker never precaches an old copy out of the browser's HTTP cache.
    .then(cache => cache.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))).then(() => Promise.all(EXTRA.map(u => cache.add(u).catch(() => null)))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function relativePath(url) {
  const base = new URL('./', self.location.href).pathname;
  const path = new URL(url).pathname;
  if (!path.startsWith(base)) return null;
  const rest = path.slice(base.length);
  return rest === '' ? './' : './' + rest;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // API calls and other origins go straight to the network
  const rel = relativePath(req.url);
  if (rel === null) return;
  const isNav = req.mode === 'navigate';
  const networkFirst = isNav || NETWORK_FIRST.has(rel);
  const cacheKey = isNav ? './index.html' : rel;

  if (networkFirst) {
    event.respondWith(
      // no-cache (revalidate) for every network-first file: a fresh index.html with a stale game.js out of the
      // HTTP cache (GitHub Pages sends max-age=600) would run new UI code against old rules.
      fetch(req, { cache: 'no-cache' }).then(resp => {
        if (resp && resp.ok) { const copy = resp.clone(); caches.open(CACHE_VERSION).then(c => c.put(cacheKey, copy)); }
        return resp;
      }).catch(() => caches.match(cacheKey).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(cacheKey).then(hit => hit || fetch(req).then(resp => {
      if (resp && resp.ok) { const copy = resp.clone(); caches.open(CACHE_VERSION).then(c => c.put(cacheKey, copy)); }
      return resp;
    }))
  );
});

self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});
