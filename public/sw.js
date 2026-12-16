const CACHE_VERSION = "restocash-erp-offline-v10";
const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/icons/pwa-192x192.png",
  "/icons/pwa-512x512.png",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .catch(() => undefined),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      const staleKeys = keys.filter((key) => key !== CACHE_VERSION);
      await Promise.all(staleKeys.map((staleKey) => caches.delete(staleKey)));
      await self.clients.claim();
      if (staleKeys.length > 0) {
        const windowClients = await self.clients.matchAll({ type: "window" });
        for (const client of windowClients) {
          try {
            client.postMessage({ type: "RESTOCASH_SW_PURGED_RELOAD" });
            if (typeof client.navigate === "function" && client.url) {
              await client.navigate(client.url);
            }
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
  // Never intercept Supabase REST, Auth, Realtime, Storage, or Edge Functions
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

  // Navigation requests: Network-first, fall back to cached app shell when offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches
              .open(CACHE_VERSION)
              .then((cache) => cache.put("/", copy))
              .catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = (await caches.match(req)) || (await caches.match("/"));
          return (
            cached ||
            new Response("Offline — Restocash ERP", {
              status: 503,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            })
          );
        }),
    );
    return;
  }

  // Same-origin & font assets: Network-First so live updates ALWAYS appear immediately when online,
  // with full cache fallback when offline.
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";

  if (isSameOrigin || isGoogleFonts) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && (res.status === 200 || res.type === "opaque")) {
            const copy = res.clone();
            caches
              .open(CACHE_VERSION)
              .then((cache) => cache.put(req, copy))
              .catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          if (cached) return cached;
          throw new Error("Offline and not in cache");
        }),
    );
  }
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
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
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
