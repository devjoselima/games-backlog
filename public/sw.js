const CACHE_NAME = "games-backlog-v2";
const PRECACHE_URLS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png",
];
const NAVIGATION_TIMEOUT_MS = 1500;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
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

function offlineHtmlResponse() {
  return new Response(
    `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Sem conexão | Backlog de Games</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0B0B10;color:#F4F4F8;font-family:system-ui,sans-serif;padding:24px;text-align:center}.box{max-width:360px}button{margin-top:16px;background:#F43F5E;color:#fff;border:0;border-radius:10px;padding:10px 18px;font-weight:600;cursor:pointer}</style></head><body><div class="box"><h2>Você está offline</h2><p style="color:#8E92A4;font-size:14px">Verifique sua conexão com a internet para carregar seu backlog.</p><button onclick="location.reload()">Tentar novamente</button></div></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cache Google Fonts so render-blocking font stylesheets don't delay Android splash screen
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Never intercept dev server internals, API routes, or TanStack Start server functions
  if (
    url.pathname.startsWith("/_serverFn") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/node_modules/")
  ) {
    return;
  }

  // Network-first with fast timeout fallback to cached app shell on slow mobile/cold starts
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);

        const networkPromise = fetch(request)
          .then((response) => {
            if (response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          const timeoutPromise = new Promise((resolve) =>
            setTimeout(() => resolve(cached), NAVIGATION_TIMEOUT_MS),
          );
          const winner = await Promise.race([networkPromise, timeoutPromise]);
          return winner || cached;
        }

        const networkRes = await networkPromise;
        return networkRes || offlineHtmlResponse();
      })(),
    );
    return;
  }

  // Cache-first for static build assets and PWA icons
  if (
    url.pathname.startsWith("/assets/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});
