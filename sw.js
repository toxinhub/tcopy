const CACHE = "tcopy-shell-v221";
const SHELL = ["./", "./index.html", "./style.css?v=213", "./app.js?v=112", "./manifest.webmanifest", "./icon.svg"];
const SHARE_DB = "tcopy-share";
const SCOPE_PATH = new URL("./", self.location.href).pathname;

function storeIncoming(text) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(SHARE_DB, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains("incoming")) open.result.createObjectStore("incoming", { keyPath: "id", autoIncrement: true });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction("incoming", "readwrite");
      tx.objectStore("incoming").add({ text, receivedAt: Date.now() });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith("tcopy-shell-") && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);

  if (request.method === "POST" && url.pathname === new URL("share/", self.registration.scope).pathname) {
    event.respondWith((async () => {
      try {
        const form = await request.formData();
        const content = [form.get("title"), form.get("text"), form.get("url")]
          .filter(value => typeof value === "string" && value.trim()).join("\n");
        if (content) await storeIncoming(content);
        return Response.redirect(new URL("?shared=1", self.registration.scope), 303);
      } catch {
        return Response.redirect(new URL("?shared=1", self.registration.scope), 303);
      }
    })());
    return;
  }

  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE_PATH)) return;

  const isDocument = request.mode === "navigate" || url.pathname.endsWith("/tcopy/") || url.pathname.endsWith("/tcopy/index.html");
  const isShellAsset = /\\.(css|js|webmanifest|svg)$/.test(url.pathname);
  if (!isDocument && !isShellAsset) return;

  // Network-first: always prefer the current deployment. Offline fallback is
  // restricted to this exact shell cache; never search older caches globally.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request, { ignoreSearch: false });
    try {
      const response = await fetch(request);
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      if (cached) return cached;
      if (isDocument) {
        const fallback = await cache.match(new URL("./index.html", self.registration.scope).toString());
        if (fallback) return fallback;
      }
      return new Response("Offline and no cached copy is available.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  })());
});
