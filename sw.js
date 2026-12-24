// IMH Notizbuch – Service Worker: App läuft offline, Updates kommen im Hintergrund.
const VERSION = "2026-12-24-1";
const SHELL = ["./", "index.html", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/imh-logo.svg", "icons/imh-finance-logo.svg", "vendor/fonts/inter-latin-wght-normal.woff2", "vendor/fonts/space-grotesk-latin-wght-normal.woff2", "vendor/pdfjs/pdf.min.js", "vendor/pdfjs/pdf.worker.min.js"];
const SHELL_CACHE = "shell-" + VERSION, FONT_CACHE = "fonts-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("shell-") && k !== SHELL_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Google-Schriften: einmal laden, dann offline aus dem Speicher
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(caches.open(FONT_CACHE).then(async (c) => {
      const hit = await c.match(req); if (hit) return hit;
      try { const res = await fetch(req); if (res.ok || res.type === "opaque") c.put(req, res.clone()); return res; } catch { return hit || Response.error(); }
    }));
    return;
  }
  if (url.origin !== self.location.origin) return; // Google-Anmeldung und Drive immer direkt
  if (req.mode === "navigate") {
    e.respondWith(caches.match("index.html", { cacheName: SHELL_CACHE }).then((hit) => hit || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { cacheName: SHELL_CACHE, ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
