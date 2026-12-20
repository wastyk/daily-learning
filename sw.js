// Offline support: the app shell is cached; content is fetched fresh when online
// and falls back to the last copy when offline.
const SHELL = "daily-shell-v3";
const CONTENT = "daily-content-v1";
const SHELL_FILES = [
  "./",
  "index.html",
  "assets/style.css",
  "assets/app.js",
  "vendor/marked.js",
  "assets/quiz.js",
  "manifest.webmanifest",
  "assets/icon-192.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== CONTENT).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;

  // Network first for everything, so new days and app updates show up right away.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          const bucket = url.pathname.includes("/content/") ? CONTENT : SHELL;
          caches.open(bucket).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
