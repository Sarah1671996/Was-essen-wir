// Hält die App-Dateien offline bereit (im Laden ist oft schlechter Empfang). Erst Netz, bei Funkloch der Zwischenspeicher.
// Bei Änderungen an der App die Versionsnummer hochzählen.
const CACHE = "einkauf-v30";
const FILES = [
  "./", "index.html", "style.css", "boot.js", "app.js", "store.js", "cats.js", "../essen-match-app/firebase-config.js",
  "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/apple-touch-icon.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("einkauf-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // "no-cache": immer beim Server nachfragen, ob es eine neuere Fassung gibt
  const net = fetch(e.request, { cache: "no-cache" }).then(res => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
    }
    return res;
  });
  e.waitUntil(net.catch(() => {})); // auch wenn schon der Zwischenspeicher geantwortet hat: frische Fassung für nächstes Mal ablegen
  const cached = () => caches.match(e.request, { ignoreSearch: true });
  // Schlechter Empfang (Netz hängt, statt abzubrechen): nach 3 Sekunden die gespeicherte Fassung nehmen
  const slow = new Promise(r => setTimeout(r, 3000)).then(async () => (await cached()) || net);
  e.respondWith(
    Promise.race([net, slow]).catch(async () => (await cached()) || Response.error())
  );
});
