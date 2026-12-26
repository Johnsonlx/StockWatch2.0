# Testbericht

Stand 26. Dezember 2026, Umgebung: Linux, Node 22, PostgreSQL 16, Deno 2.9, Chromium.

## Ergebnis

| Testart | bestanden | fehlgeschlagen |
|---|---|---|
| Rechenkern, Import, Anbieterformate | 78 | 0 |
| Datenbank auf echtem PostgreSQL | 24 | 0 |
| Browser (Chromium) | 27 | 0 |
| **Summe** | **129** | **0** |

Der Browserlauf umfasst 22 verschiedene Tests. Fünf davon laufen zweimal, mit Desktop- und mit Smartphone-Profil.

## Was echt war und was nicht

| Baustein | im Test |
|---|---|
| Anwendung, Rechenkern, Migration, Zugriffsregeln, Kursdienst | **echt**, unverändert ausgeliefert |
| PostgreSQL | **echt**, lokal |
| Supabase Auth und REST-Schnittstelle | **nachgebildet** (`tests/stack/server.ts`) |
| Yahoo, Finnhub, Frankfurter | **simuliert** |

## Nach Bereich

| Bereich | Status | Geprüft |
|---|---|---|
| Anwendung | erfolgreich getestet | Start, Navigation, keine Konsolenfehler während der Bedienungstests |
| Frontend | erfolgreich getestet | Formulare, Filter, Fehlermeldungen, Sicherung, Import |
| Backend (Kursdienst) | gegen simulierte Anbieter getestet | Abruf, Zwischenspeicher, Ausfall, Ablehnung ohne Anmeldung |
| Datenbank | erfolgreich getestet | Speichern, Laden, Regeln, 2.300 Buchungen vollständig, 5.000 Buchungen importiert |
| Portfolio | erfolgreich getestet | mehrere Käufe, Teil- und Komplettverkauf, Neukauf, Gebühren, Splits, 300 Zufallsläufe |
| Performance | erfolgreich getestet | realisiert, nicht realisiert, Dividenden, Rendite, Zinsfuß |
| API mit echten Anbietern | **nicht getestet** | aus der Testumgebung gesperrt |
| Synchronisierung | gegen Nachbau getestet | zwei Geräte, Änderungskonflikt, gleichzeitiger Verkauf (20 Läufe), abgebrochene Verbindung |
| Sicherheit | erfolgreich getestet | fremde Daten unsichtbar, ohne Anmeldung kein Zugriff, Skript-Einschleusung in einer Notiz, keine Geheimnisse in der Auslieferung, `npm audit` ohne Fund |
| Mobile Ansicht | in Chromium getestet | 320, 390, 768 und 1280 Pixel, hell und dunkel angesehen |

## Beim Testen gefunden und behoben

1. `0.125` wurde als 125 gelesen
2. Der Plus-Knopf hatte auf dem Smartphone keinen Namen für Screenreader
3. „Alle verkaufen“ verschwand genau dann, wenn zu viele Stücke eingegeben waren
4. Fehlermeldungen lagen verdeckt hinter offenen Dialogen

Nach jeder Korrektur liefen die betroffenen Tests erneut, am Ende alle.

## Nicht getestet

- **Echtes Supabase-Projekt**: Anmeldung, E-Mail-Bestätigung, Passwort zurücksetzen, Bereitstellung des Kursdienstes
- **Echte Kurse**: Das Yahoo-Format ist nach Dokumentation Dritter umgesetzt. Für Frankfurter wurde die Struktur einer echten Antwort geprüft.
- **Safari, Firefox, echte Smartphones**, Screenreader
- **Übernahme deiner tatsächlichen Altdaten**: geprüft nur mit nachgebauten Beispielen
- Veröffentlichung über GitHub Actions

## Abnahmekriterien

| Nr. | Kriterium | Status |
|---|---|---|
| 1 bis 4 | Portfolio, Käufe und Verkäufe, Gewinne, Trennung | erfüllt |
| 5 | Kursversorgung mit Fehlerbehandlung | implementiert, mit echten Anbietern offen |
| 6 | dauerhaft gespeichert, synchronisiert | implementiert, mit echtem Supabase offen |
| 7 | Desktop und Smartphone | in Chromium erfüllt, echte Geräte offen |
| 8 | gemeinsame Datenbasis | erfüllt |
| 9 | keine bekannten kritischen Fehler | keine bekannt |
| 10 bis 12 | Dokumentation, Testbericht, Quellcode | erfüllt |

## Nachtrag: Zeiträume im Kursverlauf

Geprüft mit erfundenen Kursen: alle acht Zeiträume, Prozentrechnung, Darstellung auf schmalem Bildschirm, auch mit der Einfügedatei `market-einfuegen.ts`. **Nicht geprüft:** die Tageskurse (1T, 1W) und die lange Historie der echten Kursquelle.
