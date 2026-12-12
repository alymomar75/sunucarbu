const CACHE_NAME = "sunu-offline-v1";
const OFFLINE_URL = new URL("./offline.html", self.registration.scope).href;
const ICON_URL = new URL("./icon.svg", self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll([OFFLINE_URL, ICON_URL]))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith("sunu-offline-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;

  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) return response;

      if (response.status === 404) return response;

      console.warn("SunuCarbu page request returned HTTP", response.status);
      return await caches.match(OFFLINE_URL) || response;
    } catch (error) {
      console.warn("SunuCarbu page request failed; serving offline fallback:", error);
      const fallback = await caches.match(OFFLINE_URL);
      if (fallback) return fallback;
      throw error;
    }
  })());
});
