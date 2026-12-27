const CACHE_VERSION = "ilits-2028-v1";
const STATIC_CACHE = `ilits-static-${CACHE_VERSION}`;
const PRECACHE_ASSETS = [
  "/offline.html",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE_ASSETS)),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== STATIC_CACHE)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Jangan pernah mencegat/meng-cache request RSC, API, auth, atau halaman keuangan sensitif.
  if (
    url.searchParams.has("_rsc")
    || url.pathname.startsWith("/api/")
    || url.pathname.startsWith("/auth/")
  ) {
    return;
  }

  // Aset statis immutable (JS/CSS build hash, font, ikon PWA): Cache-First.
  if (
    url.pathname.startsWith("/_next/static/")
    || url.pathname.startsWith("/fonts/")
    || url.pathname.startsWith("/icons/")
    || url.pathname === "/offline.html"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
    return;
  }

  // Navigasi dokumen HTML: Network-First murni tanpa menyimpan HTML terautentikasi di CacheStorage;
  // saat jaringan benar-benar putus, sajikan /offline.html yang membaca snapshot rundown/pos lokal.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => caches.match("/offline.html")),
    );
  }
});
