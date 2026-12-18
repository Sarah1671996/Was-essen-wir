# Versionen der Einkaufs-App

Die aktuelle Version steht in der App unter ⚙ ganz unten.
Jede Version hat in Git einen Tag `einkauf-vN`.

## Zurück zu einer älteren Version

Die App-Dateien kommen aus dem Tag zurück. Das wird als **neue** Version veröffentlicht, z. B. „Version 5 = Stand von Version 3“, damit nichts verloren geht und man auch wieder vorwärts springen kann:

```bash
git checkout einkauf-v3 -- einkauf-app
```

Danach in `app.js` `APP_VERSION`/`APP_DATE` und in `sw.js` die `CACHE`-Nummer hochzählen (die Handys laden sonst die neue alte Version nicht), committen, taggen, pushen.
Die Firestore-Regeln bleiben, wie sie sind: Sie erlauben die neueren Felder nur zusätzlich, ältere Versionen laufen damit weiter.

## Versionen

### Version 10 · 18.12.2026
- Die Prospekt-Taste ist jetzt auch in der einfachen Ansicht da (vorher mit der Zeile „Ich gehe jetzt“ ausgeblendet).

### Version 9 · 18.12.2026
- Was man ins Feld tippt, wird nicht mehr an Kommas aufgeteilt: „Salami 1,79 €“ bleibt ein Eintrag. Eingefügte Listen werden nur noch an Zeilen getrennt, beim Einsprechen nie an einem Komma in einer Zahl.

### Version 8 · 17.12.2026
- Gutschrift für wen: Beim Haken „➖ Gutschrift“ wählt man die Person (vorausgewählt: die andere). So kann Sarah den Bon eintragen, den Mama bezahlt hat, und ihren eigenen Anteil als Gutschrift für Mama buchen. Das wird von dem abgezogen, was Mama zurückzahlt.

### Version 7 · 17.12.2026
- Kassenbons mit Minusbetrag (Gutschrift): Haken „➖ Gutschrift“ im Kassenbon oder ein Minus vor den Betrag tippen. Steht grün mit „Gutschrift für …“ in den Ausgaben.
- Die Gutschrift wird verrechnet: Sie mindert, was die Person selbst zurückzahlen muss (PayPal-Knopf und „noch offen“).
- Braucht neue Firestore-Regeln (Betrag darf negativ sein).

### Version 6 · 16.12.2026
- Schnellerer, robusterer Start: Die Google-Prüfung (App Check) läuft erst beim Kassenbon-Lesen statt beim Start; angemeldet wird ohne Netz, wenn man schon angemeldet ist; bei schlechtem Empfang nimmt die App nach 3 Sekunden die gespeicherten Dateien.
- Beim Start steht „Lädt …“. Die Notbremse kommt erst nach 15 Sekunden oder bei einem echten Fehler der App, nicht mehr bei fremden Fehlern. „Neu laden“ leert den Zwischenspeicher nur noch bei echtem Fehler.
- Private Einträge: Schloss 🔓/🔒 links am Eingabefeld oder „Nur für mich“ im Eintrag. Die anderen sehen sie nicht (auch nicht im Verlauf oder bei „Oft gekauft“).
- Braucht neue Firestore-Regeln (Feld „private“ bei Einträgen und Verlauf).

### Version 5 · 16.11.2026
- Kassenbon lesen per KI: Die App weist sich jetzt per App Check (reCAPTCHA Enterprise) bei Google aus. Ohne diesen Nachweis lehnt Google die KI-Anfragen ab.

### Version 4 · 16.11.2026
- Keine Reiter mehr: Eine Liste für alles. Angebote, die erst später gelten, stehen blass mit „ab Do …“ in ihrer Abteilung und sind ab dem Tag ganz normal.
- Schalter „Angebot ab: – / Mo / Do / Fr“ unter dem Eingabefeld, bleibt beim Durchgehen eines Prospekts eingestellt.
- Im Eintrag „Gilt ab“ und „Gilt bis“ (nur an dem Tag / bis Samstag / anderer Tag).
- Abgelaufene Angebote verschwinden aus der Liste in „Angebot abgelaufen“ ganz unten: „Trotzdem kaufen“, löschen oder alle löschen.

### Version 3 · 10.11.2026
- Notbremse beim Start (boot.js): Startet die App nicht, kommt statt eines schwarzen Bildschirms eine Meldung mit dem Fehler und „Neu laden“ (leert den Zwischenspeicher).
- Sonst wie Version 2.

### Version 2 · 10.11.2026
- Reiter in jeder Liste: „Jetzt“, „ab Mo …“ (Prospekt der nächsten Woche) und 📅 für einen anderen Tag. Was man dort einträgt, steht ab dem Tag von selbst unter „Jetzt“.
- Angebot am Eintrag: „Im Angebot?“ mit „Gilt schon“, „ab Do/Fr/Mo …“ oder Kalender. Anzeige mit Kalenderwoche, z. B. „KW 46 · Angebot bis Sa“ oder „Angebot vorbei“.
- Einträge, die älter als eine Woche sind, zeigen „seit KW …“.
- Nach dem Eintragen scrollt die Liste zum Eintrag, und er leuchtet kurz auf.
- Versionsnummer unter ⚙.

### Version 1 · 06.11.2026
Alles bis einschließlich: abgehakte Sachen bleiben nach „Fertig eingekauft“ durchgestrichen stehen, Prospekt-Taste mit eigenem Link pro Laden, Meine Einkaufszeit, Abteilungen in Ladenreihenfolge.
