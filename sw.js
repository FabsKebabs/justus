// WeFlix app helper. It lets phones install WeFlix as an app, and shows a friendly
// "you're offline" screen instead of the browser's error page when there's no connection.
// It never stores the site itself, so updates always arrive straight away.
const OFFLINE_CACHE = "weflix-offline-v1";
const OFFLINE_PAGE = "/offline.html";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then(cache => cache.addAll([OFFLINE_PAGE, "/icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== OFFLINE_CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  // only whole-page loads; everything else (pictures, data, players) goes to the network untouched
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE_PAGE)));
});
