// Powiadomienia ASZdziennika. Niczego nie zapisuje i nie podmienia: tylko pokazuje powiadomienie i otwiera aplikację.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => e.waitUntil(self.registration.showNotification("Przejrzyj najnowsze treści", {   // nazwę aplikacji dopisuje system
  icon: "ikona.png?v=2", tag: "asz-nowe", renotify: true, lang: "pl" })));
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const okna = await self.clients.matchAll({ type: "window", includeUncontrolled: true }), okno = okna.find(o => o.url.startsWith(self.registration.scope));
    if (okno) { okno.postMessage("wszystko"); try { return await okno.focus(); } catch {} }
    return self.clients.openWindow("./");
  })());
});
