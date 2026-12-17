const CACHE = "syswork-shell-v2";
const asset = (p) =>
  p.startsWith("/_next/static/") ||
  [
    "/syswork.webp",
    "/oficina.jpg",
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest",
  ].includes(p);
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        c.addAll([
          "/",
          "/manifest.webmanifest",
          "/icon-192.png",
          "/icon-512.png",
          "/syswork.webp",
          "/oficina.jpg",
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("syswork-shell-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data?.type === "assets") {
    const urls = event.data.urls.filter((s) => {
      const u = new URL(s, self.location.origin);
      return u.origin === self.location.origin && asset(u.pathname);
    });
    event.waitUntil(
      caches
        .open(CACHE)
        .then((c) => Promise.allSettled(urls.map((u) => c.add(u)))),
    );
  }
});
self.addEventListener("fetch", (event) => {
  const u = new URL(event.request.url);
  if (
    u.origin !== self.location.origin ||
    event.request.method !== "GET" ||
    u.pathname.startsWith("/api/")
  )
    return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(async (r) => {
          if (r.ok && u.pathname === "/")
            await (await caches.open(CACHE)).put("/", r.clone());
          return r;
        })
        .catch(() => caches.match("/")),
    );
  } else if (asset(u.pathname)) {
    event.respondWith(
      caches.open(CACHE).then(async (c) => {
        const hit = await c.match(event.request);
        if (hit) return hit;
        const r = await fetch(event.request);
        if (r.ok) await c.put(event.request, r.clone());
        return r;
      }),
    );
  }
});
