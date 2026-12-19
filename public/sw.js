const CACHE_VERSION = "restocash-erp-offline-v11";
const SHELL_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/offline-precache.json",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/icons/pwa-192x192.png",
  "/icons/pwa-512x512.png",
];

async function cacheResponse(cache, request, response) {
  if (response && response.status === 200 && response.type !== "opaque") {
    try {
      await cache.put(request, response.clone());
    } catch {
      // Storage quota or a non-cacheable response must not stop the app from running.
    }
  }
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      await Promise.all(
        SHELL_ASSETS.map(async (asset) => {
          try {
            const response = await fetch(asset, { cache: "reload" });
            await cacheResponse(cache, asset, response);
          } catch {
            // Keep installing even when one optional icon or manifest is unavailable.
          }
        }),
      );

      // The build emits this manifest with every lazy-loaded JS/CSS bundle and local font.
      // Pre-caching the bundles makes unopened routes load while disconnected too.
      try {
        const manifestResponse = await fetch("/offline-precache.json", { cache: "no-store" });
        if (manifestResponse.ok) {
          const manifest = await manifestResponse.json();
          const assets = Array.isArray(manifest?.assets) ? manifest.assets : [];
          await Promise.all(
            assets.map(async (asset) => {
              if (typeof asset !== "string" || !asset.startsWith("/") || asset.startsWith("//")) return;
              try {
                const response = await fetch(asset, { cache: "reload" });
                await cacheResponse(cache, asset, response);
              } catch {
                // Individual lazy chunks can be retried on the next online visit.
              }
            }),
          );
        }
      } catch {
        // The runtime shell remains usable even if a third-party/static host omits the manifest.
      }
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const staleKeys = keys.filter((key) => key.startsWith("restocash-erp-offline-") && key !== CACHE_VERSION);
      await Promise.all(staleKeys.map((staleKey) => caches.delete(staleKey)));
      await self.clients.claim();
      if (staleKeys.length > 0) {
        const windowClients = await self.clients.matchAll({ type: "window" });
        for (const client of windowClients) {
          try {
            client.postMessage({ type: "RESTOCASH_SW_PURGED_RELOAD" });
          } catch {
            // ignore
          }
        }
      }
    })(),
  );
});

function isBypassUrl(url) {
  const href = url.href;
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  // Never cache API, Supabase REST/Auth/Realtime/Storage or local-vault responses.
  if (
    href.includes("supabase.co") ||
    url.pathname.startsWith("/rest/v1/") ||
    url.pathname.startsWith("/auth/v1/") ||
    url.pathname.startsWith("/realtime/v1/") ||
    url.pathname.startsWith("/functions/v1/") ||
    url.pathname.startsWith("/api/")
  ) {
    return true;
  }
  return false;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (isBypassUrl(url)) return;
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!isSameOrigin && !isGoogleFonts) return;

  const isHashedBuildAsset =
    isSameOrigin &&
    (url.pathname.startsWith("/assets/") ||
      /\\.(?:js|css|woff2?|ttf|otf|wasm)$/.test(url.pathname));

  // Hashed application bundles are immutable: serve the complete precached version offline.
  if (isHashedBuildAsset) {
    event.respondWith(
      caches.match(req).then(async (cached) => {
        if (cached) return cached;
        const response = await fetch(req);
        if (response && response.status === 200) {
          const cache = await caches.open(CACHE_VERSION);
          await cacheResponse(cache, req, response);
        }
        return response;
      }),
    );
    return;
  }

  // Network-first for documents and mutable assets; keep the exact route as well as the shell.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then(async (response) => {
          if (response && response.status === 200) {
            const cache = await caches.open(CACHE_VERSION);
            await cacheResponse(cache, req, response);
            if (url.pathname === "/") await cacheResponse(cache, "/", response);
          }
          return response;
        })
        .catch(async () => {
          const cachedRoute = await caches.match(req);
          if (cachedRoute) return cachedRoute;
          const shell = (await caches.match("/")) || (await caches.match("/index.html"));
          return (
            shell ||
            new Response("Offline — Restocash ERP", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }),
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then(async (response) => {
        if (response && response.status === 200) {
          const cache = await caches.open(CACHE_VERSION);
          await cacheResponse(cache, req, response);
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        throw new Error("Offline and this asset has not been cached yet.");
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/oven";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url && client.url.includes(targetUrl) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
      return undefined;
    }),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (data && data.type === "SHOW_KITCHEN_NOTIFICATION" && self.registration) {
    const p = data.payload || {};
    event.waitUntil(
      self.registration.showNotification(p.title || "طلب جديد في المطبخ", {
        body: p.body || "وصل طلب جديد إلى شاشة الفرن والمطبخ",
        icon: "/icons/pwa-192x192.png",
        badge: "/icons/pwa-192x192.png",
        tag: p.tag || "kitchen-new-order",
        renotify: true,
        requireInteraction: true,
        silent: false,
        vibrate: [350, 120, 350, 120, 500],
        data: { url: "/oven" },
      }),
    );
  }
});
