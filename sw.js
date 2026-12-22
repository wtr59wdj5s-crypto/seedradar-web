/* Seed Radar service worker: versioned, cache-first, fully usable offline. */

const CACHE_NAME = "seed-radar-v2.3.0";
const PRECACHE = [
  "./",
  "./index.html",
  "./LICENSE.txt",
  "./THIRD_PARTY_NOTICES.txt",
  "./css/styles.css",
  "./css/liquid-glass.css",
  "./js/app.js",
  "./js/i18n.js",
  "./js/engine-client.js",
  "./js/map-view.js",
  "./js/map-detail-worker.js",
  "./js/finder-worker.js",
  "./js/seed.js",
  "./js/structures.js",
  "./js/biomes.js",
  "./engine/seed_engine.js",
  "./engine/seed_engine.wasm",
  "./manifest.webmanifest",
  "./manifest.zh.webmanifest",
  "./icons/favicon.svg",
  "./icons/favicon.png",
  "./icons/icon-192.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // App installers can be large; always let the browser download them
  // directly instead of filling the offline cache with APK/IPA binaries.
  if (url.pathname.endsWith(".apk") || url.pathname.endsWith(".ipa") || url.pathname.includes("/downloads/")) {
    return;
  }

  // Cache-first for repeat visits. The cache is versioned by CACHE_NAME and
  // the newly activated worker precaches the current release, so updates
  // still replace the old bundle as soon as the app reloads.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          if (request.mode === "navigate") {
            const fallback = await caches.match("./index.html");
            if (fallback) return fallback;
          }
          return Response.error();
        });
    }),
  );
});
