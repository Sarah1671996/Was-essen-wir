// Notbremse: Startet die App nicht (z. B. halb alte, halb neue Dateien nach einem Update),
// kommt statt eines leeren Bildschirms eine Meldung mit "Neu laden". Bewusst einfaches altes JavaScript,
// damit es auch läuft, wenn app.js gar nicht geladen werden kann. app.js setzt window.__ekShown, sobald etwas zu sehen ist.
// Bis dahin steht "Lädt …" da.
(function () {
  var reason = "", timedOut = false;
  function show(msg) {
    if (window.__ekShown) return;
    var box = document.getElementById("bootFail");
    if (!box) return;
    document.getElementById("bootFailMsg").textContent = msg ? "Fehler: " + msg : "";
    box.hidden = false;
  }
  // Nur Fehler aus den eigenen Dateien zählen sofort. Fremde Fehler (Schriften, Google-Prüfung) bremsen den Start nicht
  // und wurden früher fälschlich als "nicht gestartet" angezeigt; die merken wir uns nur für die Meldung nach der Wartezeit.
  var own = function (url) { return !!url && url.indexOf(location.origin) === 0; };
  window.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) { // Datei ließ sich nicht laden
      if (t.tagName === "SCRIPT" && own(t.src)) show("Datei fehlt: " + t.src);
      return;
    }
    if (own(e.filename)) show(e.message);
    else reason = reason || e.message;
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    reason = reason || (e.reason && (e.reason.message || String(e.reason)));
  });
  setTimeout(function () { timedOut = true; show(reason || "Start dauert zu lange (schlechtes Netz?)"); }, 15000);
  document.addEventListener("DOMContentLoaded", function () {
    document.getElementById("bootReload").onclick = function () {
      // Nur bei echtem Fehler den Zwischenspeicher leeren; bei bloßer Langsamkeit macht das den nächsten Start noch langsamer
      if (timedOut && !reason) { location.reload(); return; }
      var jobs = [];
      if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
        return Promise.all(rs.map(function (r) { return r.unregister(); }));
      }));
      if (window.caches) jobs.push(caches.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return caches.delete(k); }));
      }));
      Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
    };
  });
})();
