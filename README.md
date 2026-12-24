# My Fuhrpark

Web-App für Fahrzeuge, Fahrzeugscheine und Wartungen. Alle Daten bleiben im Browser des jeweiligen Geräts, es gibt keinen Server.

## Auf GitHub veröffentlichen

1. Auf github.com ein neues öffentliches Repository anlegen, zum Beispiel `my-fuhrpark`.
2. „uploading an existing file“ wählen und den **Inhalt** dieses Ordners hineinziehen, also alle Dateien und die Ordner `fonts`, `icons` und `vendor`. `index.html` muss ganz oben liegen. Dann „Commit changes“.
3. Unter Settings, Pages bei „Branch“ `main` und `/ (root)` wählen und speichern.
4. Nach ein bis zwei Minuten ist die App unter `https://DEIN-NAME.github.io/my-fuhrpark/` erreichbar.

Die Adresse danach nicht mehr ändern: Die Daten der Nutzer hängen am Domainnamen. Vor einem Umzug müssen alle ein Backup exportieren.

## Installieren

- iPhone: in Safari öffnen, „Teilen“, „Zum Home-Bildschirm“. Erst danach Daten eintragen, denn die installierte App hat einen eigenen Speicher.
- Android: in Chrome öffnen, Menü, „App installieren“.

## Dateien

| Datei | Inhalt |
|---|---|
| `logic.js` | Wartungsvorlagen mit Abständen, Fälligkeitsberechnung, Datenbank |
| `app.js`, `style.css` | Oberfläche |
| `ocr.js` | Auslesen des Fahrzeugscheins |
| `zip.js` | Backup-Format |
| `sw.js` | Offline-Betrieb, Prüfung im Hintergrund (Chrome auf Android) |
| `vendor/` | Tesseract.js (Apache 2.0) mit deutschem Sprachmodell |
| `fonts/` | Barlow (SIL Open Font License) |

Eigene Startwerte für Wartungen stehen in `logic.js` unter `TEMPLATES` als `[Monate, Kilometer]`.
