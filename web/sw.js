// Service worker: the app opens offline, and a new deploy is never held back.
//
// Two rules keep it safe:
//
// 1. The network always wins. Every request for the app's own files goes to
//    the network first, revalidating past the browser's HTTP cache; the copy
//    kept here is only served when the network fails, answers with a server
//    error, or takes too long. So a learner who is online gets the newest
//    deploy even if this worker is old or its update failed.
//
// 2. The offline copy is one whole deploy. scripts/build_site.py stamps BUILD
//    below with a version hashed from the site's files and the list of those
//    files. Installing fetches all of them into a cache named after the version
//    — all or nothing — and activating deletes the caches of older versions.
//    Nothing is added to that cache afterwards, so offline never mixes the
//    files of two deploys.
//
// Only Cache Storage is touched. Study progress lives in localStorage, which a
// service worker cannot reach.

// The build replaces everything between the two markers. Served unbuilt (a dev
// server pointed straight at web/), the worker keeps nothing and only passes
// requests through.
const BUILD = /* build:begin */ { version: 'dev', files: [] } /* build:end */;

const PREFIX = 'b-anki-';
const SITE_PREFIX = `${PREFIX}site-`;
const SITE_CACHE = `${SITE_PREFIX}${BUILD.version}`;
// Fonts and the certificate library come from version-pinned CDN addresses, so
// what is there never changes and can be kept across deploys.
const CDN_CACHE = `${PREFIX}cdn-v1`;
const CDN_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];
const NETWORK_TIMEOUT_MS = 4000;

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SITE_CACHE);
    // 'reload' goes past the HTTP cache, so what is kept is this deploy's
    // files. addAll() is all-or-nothing: if one file fails the install fails,
    // and the previous worker (or none) stays in charge.
    await cache.addAll(BUILD.files.map((file) => new Request(scopeUrl(file), { cache: 'reload' })));
    // Safe to take over at once: open pages keep fetching from the network.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(SITE_PREFIX) && name !== SITE_CACHE)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/** The offline copy of a request; any page address inside the app is the one page. */
async function fromSiteCache(request) {
  const cache = await caches.open(SITE_CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  if (request.mode === 'navigate') return cache.match(scopeUrl('./'));
  return undefined;
}

/** Ask the server, not the HTTP cache. A page load already revalidates itself. */
function fromNetwork(request) {
  if (request.mode === 'navigate') return fetch(request);
  return fetch(request, { cache: 'no-cache' });
}

async function networkFirst(request) {
  const network = fromNetwork(request);
  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), NETWORK_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([network, slow]);
    if (response && response.status < 500) return response;
    // Too slow, or the server is failing: the offline copy if there is one.
    const cached = await fromSiteCache(request);
    if (cached) {
      network.catch(() => {});
      return cached;
    }
    return response || await network;
  } catch {
    return (await fromSiteCache(request)) || Response.error();
  } finally {
    clearTimeout(timer);
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CDN_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const response = await fetch(request);
    // A stylesheet or script tag without crossorigin gets an opaque response,
    // whose status cannot be read; it is still the file.
    if (response.ok || response.type === 'opaque') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (url.href.startsWith(self.registration.scope)) event.respondWith(networkFirst(request));
  } else if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request));
  }
});
