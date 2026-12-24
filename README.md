# My Fuhrpark

Web-App für Fahrzeuge, Fahrzeugscheine und Wartungen. Alle Daten bleiben im Browser des jeweiligen Geräts, es gibt keinen Server.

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
