# StockWatch

Private Web-App zur Verwaltung eines Aktiendepots. React 19, TypeScript, Vite, Supabase (Anmeldung, PostgreSQL, Edge Function `market` in Deno). Veröffentlicht über GitHub Actions auf GitHub Pages, sobald etwas auf `main` landet.

Antworten, Oberfläche, Kommentare und Dokumentation sind auf Deutsch.

## Zusammenarbeit

- Der Betreiber ist kein Datenbankfachmann. Anleitungen einfach und Schritt für Schritt schreiben, Code zum Einfügen vollständig zeigen.
- Nur ändern, was verlangt wurde. Auffälligkeiten nennen, nicht ungefragt umbauen.
- Vor dem Zusammenführen nach `main` immer eine Zustimmung einholen, denn das veröffentlicht sofort.
- Am Ende sagen, ob in Supabase etwas zu tun ist. SQL und die Funktion `market` spielt der Betreiber von Hand ein; GitHub erreicht Supabase nicht.
- Ehrlich berichten: getestet, nicht getestet, offen. Nichts als fertig melden, was nicht geprüft ist.

## Feste Regeln

- Keine erfundenen Kurse. Fehlende oder veraltete Daten sichtbar kennzeichnen.
- Kein Datenverlust, bestehende Buchungen nie unbemerkt ändern.
- Keine Geheimnisse im Frontend oder im Repository.
- Bestehende Funktionen erweitern statt parallele zu bauen. `src/ui/StockChart.tsx` ist der einzige Aktienchart und enthält auch Formular und Liste der Kursalarme. Status, Richtung und Rundung nur über `src/core/alerts.ts`.
- FIFO gilt je Depot. Seiten mit Depotauswahl nutzen `useDepotView()`, alle anderen `useDepot()`.
- Daten nur über `useDepot()` und `useExtras()` lesen, nie direkt aus Supabase.
- Rechenregeln: erst der Test in `tests/unit`, dann `src/core`. Betrifft es die Reihenfolge von Buchungen, auch `check_holdings` und `build_backup` in der Datenbank anpassen.
- Datenbank: immer eine neue Datei in `supabase/migrations`, bestehende nie ändern. Supabase lehnt UPDATE und DELETE ohne WHERE ab. Jede neue Tabelle braucht `own_rows` und `mfa_gate`. Ändert sich das Sicherungsformat, auch `build_backup` angleichen.
- Nach Änderungen an `supabase/functions/market` auch `supabase/market-einfuegen.ts` angleichen. Das ist dieselbe Funktion in einer Datei zum Einfügen im Supabase-Dashboard.
- Branche, Land und Anlageklasse nur über `classify()` lesen. Vorschläge nie in die Datenbank schreiben, eigene Angaben haben Vorrang.
- Steuerregeln nur in `LAW`, `SOURCES` und `CHECKED` in `src/core/tax.ts`, jede Änderung mit amtlicher Fundstelle. Werte der Bank haben Vorrang.
- Schreibende Aufrufe laufen immer über den Store: `src/data/offline.ts` sperrt sie ohne Verbindung und liefert beim Lesen den letzten Stand. Neue Leseabfragen dort in `KEYS` eintragen.
- Fehler nur über `report()` melden. `scrub()` in `src/core/errors.ts` entfernt Beträge, Namen und eigene Texte; nichts daran vorbei senden.
- Abmelden nur über `signOut()` oder `signOutEverywhere()` in `src/data/signOut.ts`, damit gespeicherte Daten und Push auf dem Gerät verschwinden.
- Fremde Server und Skripte sperrt die Content-Security-Policy in `vite.config.ts`. Nur bewusst erweitern.
- Neue Daten, Empfänger oder Speicherfristen auch auf der Datenschutzseite in `src/pages/Info.tsx` nachtragen.
- Neue Tabellen, in die die App schreibt, brauchen eine Obergrenze (`guard_amount`), `access_gate` und `guard_write`.
- Adminfunktionen heißen `admin_…`, beginnen mit `admin_guard()` und stehen in der Liste `CALLS` in `tests/db/schema.test.ts`.
- Fragen und Antworten der Hilfe nur in `src/core/faq.ts`. Tabellen in `<Scroll>` setzen, Seitentitel über `usePageTitle()`.
- Ereignisse aus dem Depot (`src/core/inbox.ts`) entstehen nur aus vorhandenen Daten. Aktien-News (`src/core/news.ts`) zeigen Überschrift, Quelle, Zeit und Link unverändert, nie zusammengefasst oder erfunden.
- Farben, Größen und Bewegung nur in `src/theme.css`. Neue Bereiche nur in der Liste `NAV` in `src/ui/Shell.tsx`. Schriften über `--font` und `--head`. Alle vier Designs (Hell, Alternativ, Dunkel und das nur in den Einstellungen wählbare Schieferblau) und das Hauptfeld im Dashboard prüfen.

## Prüfen

```bash
npm ci
npm run typecheck
npm test            # Rechenkern
npm run test:db     # braucht PostgreSQL ab 14
npm run test:e2e    # braucht PostgreSQL und Chromium; anderer Pfad über CHROMIUM_PATH, anderer Browser über BROWSER_NAME=firefox oder webkit
```

`npx playwright test geraete design` prüft 18 Bildschirmgrößen und die Kontraste. WebKit: `tests/webkit/pruefung.py`.

Zweige mit dem Namen `paket-…` prüft GitHub in Chromium, Firefox und WebKit (`.github/workflows/tests.yml`), ohne etwas zu veröffentlichen.

Die Kursanbieter und der Push-Dienst sind in den Tests nachgebildet.

## Nachlesen

- `docs/TECHNIK.md`: Aufbau, Datenbank, Kursdienst
- `docs/BERECHNUNG.md`: alle Rechenregeln
- `docs/DESIGN.md`: Farben, Navigation, Bewegung
- `docs/EINRICHTUNG.md`: Supabase und GitHub einrichten
- `docs/TESTBERICHT.md`, `docs/ABSCHLUSSBERICHT.md`: Stand und offene Punkte

## Noch offen (Stand 2. Januar 2027, Version 6.2)

- Depots, Verrechnungskonto und Sparpläne im echten Betrieb
- Anmeldung in zwei Schritten, automatische Sicherung und Quellenanzeige im echten Supabase-Projekt
- Aktien-News mit der echten Quelle: Trefferzahl und Sprache bei deutschen Aktien
- Alarm mit einem echten Kurs an einem Handelstag
- Neues Design auf dem iPhone: schwebende Reiter, Bildschirmtastatur, App-Symbol
- Alarme im Chart setzen, pausieren und den Nachrichtenweg je Alarm wählen: im echten Supabase-Projekt und auf dem iPhone
- Branche, Land und Zielgewichte im echten Supabase-Projekt; Land über einen echten Finnhub-Schlüssel
- Verlusttöpfe und Teilfreistellung gegen eine echte Steuerbescheinigung, Jahresbericht am iPhone drucken, Quartalstermine mit echtem Finnhub-Schlüssel
- Charts, Marktvergleich und Dividendenvorschau mit echten Kursen
- Offline-Ansicht und Hinweis auf eine neue Version auf echten Smartphones
- Überall abmelden, Mengengrenzen und Content-Security-Policy im echten Supabase-Projekt und auf dem iPhone
- Registrierung mit Einladungscode im echten Supabase-Projekt; Impressum und Datenschutz sind nicht anwaltlich geprüft
- Adminbereich im echten Supabase-Projekt: Code-Abfrage nach einer Stunde, Passwort setzen, Konto löschen
