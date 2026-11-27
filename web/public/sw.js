// Lưu trang và dữ liệu lần gần nhất để vẫn mở được sổ tay và số liệu cũ khi máy chủ không trả lời.
// Mạng trước, bộ nhớ sau: có mạng thì luôn lấy bản mới và cập nhật bản lưu; mất mạng thì trả bản lưu, gắn x-offline.
const CACHE = "iiot-soc-v1";
const PRELOAD = ["/", "/live/runbook.json", "/live/policy.json", "/live/labels.json", "/live/sources.json", "/live/card.json"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRELOAD)).catch(() => undefined));
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(async () => {
      const hit = (await caches.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? await caches.match("/") : null);
      if (!hit) return new Response("Không có bản lưu", { status: 503 });
      const headers = new Headers(hit.headers);
      headers.set("x-offline", "1");
      return new Response(await hit.blob(), { status: hit.status, headers });
    }),
  );
});
