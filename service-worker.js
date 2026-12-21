/* Service Worker – Quản lý vi phạm (PWA) */
importScripts("./version.js");
const CACHE = self.APP_CACHE || "quan-li-vi-pham-dev";

const ASSETS = [
  "./",
  "./index.html",
  "./index.css",
  "./ice-sound.js",
  "./index-auth.js",
  "./index-main.js",
  "./index-ranking.js",
  "./student-eval.js",
  "./student-eval.css",
  "./login.html",
  "./login.css",
  "./tokens.css",
  "./style.css",
  "./theme.css",
  "./tailwind.css",
  "./theme-init.js",
  "./version.js",
  "./icons.js",
  "./sw-register.js",
  "./config.js",
  "./ui.js",
  "./app-auth.js",
  "./auth.js",
  "./student-data.js",
  "./excel.js",
  "./app-shell.js",
  "./profile.html",
  "./profile.js",
  "./admin.html",
  "./admin.js",
  "./danhsach.html",
  "./calendar.html",
  "./quanly-sv.html",
  "./gan-coso.html",
  "./firebase.js",
  "./firebase-projects.js",
  "./sendfirebase.js",
  "./list.js",
  "./script-improved.js",
  "./presence.js",
  "./realtime-sync.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-512-maskable.png",
  "./assets/santa-hat.png"
];

// Không cache file dữ liệu/công cụ nhạy cảm.
function isSensitive(url) {
  const name = url.pathname.split("/").pop();
  return name === "students.json" || name === "students1.json" ||
    name === "upload-students.html" || name === "xoa-students.html";
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(ASSETS.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then(async (keys) => {
        const old = keys.filter((k) => k !== CACHE && k.indexOf("quan-li-vi-pham-") === 0);
        await Promise.all(old.map((k) => caches.delete(k)));
        return old.length;
      })
      .then(async (hadOldCache) => {
        await self.clients.claim();
        if (!hadOldCache) return;
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        clients.forEach((client) => {
          client.postMessage({ type: "APP_UPDATED", version: self.APP_VERSION || CACHE });
        });
      })
  );
});

// Chỉ cache static từ CDN trong whitelist (Firebase SDK + SheetJS).
// Các origin khác (API Firebase…) phải đi thẳng, không lưu vào Cache Storage.
const CACHEABLE_CDN_HOSTS = new Set([
  "www.gstatic.com",
  "cdnjs.cloudflare.com"
]);

function isCacheableOrigin(url) {
  return url.origin === location.origin || CACHEABLE_CDN_HOSTS.has(url.hostname);
}

function putIfCacheable(request, res) {
  if (!res) return;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (!isCacheableOrigin(url)) return;
  // Chỉ cache phản hồi thành công; bỏ qua opaque/redirect.
  if (res.ok && (res.type === "basic" || res.type === "cors")) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Dữ liệu sinh viên / tool nội bộ: luôn đi mạng, không cache.
  if (isSensitive(url)) {
    e.respondWith(fetch(req));
    return;
  }

  // HTML: network-first, offline trả đúng trang đã cache, rồi mới về index.
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          putIfCacheable(req, res);
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req) ||
            await caches.match(req, { ignoreSearch: true });
          return cached || (await caches.match("./index.html"));
        })
    );
    return;
  }

  // CSS/JS cùng origin: network-first để deploy xong không chạy bản cũ thêm 1 lần.
  if (url.origin === location.origin &&
      (req.destination === "script" || req.destination === "style")) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          putIfCacheable(req, res);
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // JSON/HTML cùng origin: network-first.
  if (url.origin === location.origin && /\.(?:json|html?)(?:$|\?)/.test(url.pathname)) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          putIfCacheable(req, res);
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // CDN trong whitelist / cùng origin: stale-while-revalidate.
  // Origin khác (API Firebase, auth…) không chặn, không cache.
  if (!isCacheableOrigin(url)) return;

  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          putIfCacheable(req, res);
          return res;
        })
        .catch(() => cached);

      return cached || network;
    })
  );
});
