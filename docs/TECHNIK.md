# Technik

## Projektstruktur

```
src/core/       Rechenkern ohne Oberfläche und Netzwerk
src/data/       Store-Schnittstelle, Supabase- und Demo-Anbindung, gemeinsame Datenbasis
src/ui/         Bausteine, Buchungsformular, Diagramme
src/pages/      Seiten
supabase/       Migration, Kursdienst, Konfiguration
tests/unit      Rechenregeln, Import, Anbieterformate
tests/db        Datenbankregeln auf echtem PostgreSQL
tests/e2e       Bedienung im Browser
tests/stack     lokaler Nachbau der Supabase-Umgebung für die Browsertests
tests/altsystem Nachweis der Altfehler
```

## Datenbank

| Tabelle | Zweck |
|---|---|
| `securities` | Aktie je Konto: Symbol, Name, Währung, Watchlist, Verkaufsziel, Kauflimit, Notiz |
| `depots` | Depots je Konto; genau eines ist das Hauptdepot; `cash_since` schaltet das Verrechnungskonto ein |
| `cash_entries` | Einzahlung, Auszahlung, Zinsen, Kontogebühr. Käufe und Verkäufe stehen nur in `transactions` |
| `savings_plans`, `plan_runs` | Sparpläne und erledigte Termine (gebucht oder ausgelassen) |
| `transactions` | Buchungsjournal: Depot, beim Übertrag das aufnehmende Depot, Art, Datum, Stück, Kurs, Betrag, Verhältnis, Währung, Umrechnungskurs, Gebühr, Steuer |
| `user_settings` | Vergleichswert, gemerkte Import-Zuordnungen, E-Mail für Alarme |
| `tax_years` | Freibetrag, weitere Erträge und Angabe der Bank je Jahr |
| `alerts` | Kursalarme mit Auslösezeitpunkt und Versandstatus |
| `alert_events` | je Alarm: Auslösung, E-Mail, Fehlversuch, Prüfung nicht möglich; ein Jahr |
| `alert_runs` | jeder Lauf der automatischen Prüfung; 14 Tage |
| `transaction_log` | geänderte und gelöschte Buchungen mit alten Werten, schreibt nur die Datenbank |
| `backups` | automatische Sicherungen mit Inhalt, die letzten acht je Konto; schreibt nur die Datenbank |
| `source_status` | je Kursquelle letzter Erfolg und letzter Fehler, ohne Aktiennamen |
| `alert_config` | geheimer Schlüssel des Zeitplans und letzter Lauf, nur für den Server |
| `market_cache` | Zwischenspeicher des Kursdienstes, nur für den Server |

| Funktion | Zweck |
|---|---|
| `record_transaction` | Aktie und Buchung in einem Schritt; dieselbe Kennung bucht nie doppelt |
| `import_data` | Import ganz oder gar nicht, wiederholbar |
| `book_plan` | Kauf aus einem Sparplan und erledigter Termin in einem Schritt, jeder Termin höchstens einmal |
| `main_depot`, `fill_depot` (Trigger) | Hauptdepot, wenn eine Buchung keines nennt |
| `delete_all_data` | löscht die Daten des angemeldeten Kontos |
| `depot_version` | Kennung des Datenstands für den Abgleich |
| `mfa_ok` | wahr, wenn kein Code eingerichtet ist oder die Sitzung mit Code bestätigt wurde |
| `weekly_backup`, `build_backup` | wöchentliche Sicherung, Inhalt wie `makeBackup` in `src/core/transfer.ts` |
| `source_result` | vermerkt den Zustand einer Kursquelle |
| `log_transaction`, `log_security_delete` (Trigger) | füllen den Änderungsverlauf |
| `check_holdings` (Trigger) | Bestand darf in keinem Depot an einem Tag negativ werden |
| `lock_security` (Trigger) | verhindert gleichzeitigen Verkauf desselben Bestands |

## Kursdienst

`POST /functions/v1/market` mit Anmeldung, Aktionen `quotes`, `history`, `intraday`, `fx`, `search`, `profile`, `earnings`, `test-alert-mail`. Mit dem Schlüssel des Zeitplans (`x-alarm-key`) zusätzlich `check-alerts`.

| Anbieter | Verwendung | Zwischenspeicher | Hinweis |
|---|---|---|---|
| Yahoo Finance `v8/finance/chart` | Kurse, Historie, Splits | 60 s, 6 h | **inoffiziell**, kann ohne Ankündigung ausfallen; nur private Nutzung |
| Yahoo Finance `v1/finance/search` | Suche | 24 h | inoffiziell |
| Yahoo Finance `v1/finance/search` | Vorschlag für Branche und Anlageklasse (`profile`) | 30 Tage | inoffiziell; kein Land, bei ETFs keine Branche |
| Finnhub `calendar/earnings` | Termine für Quartalszahlen (`earnings`) | 24 h | freiwillig, eigener Schlüssel, kostenlos nur Aktien an US-Börsen |
| Finnhub `stock/profile2` | Vorschlag für das Land | 30 Tage | freiwillig, eigener Schlüssel, kostenlos nur Aktien an US-Börsen |
| Finnhub `quote` | Reserve für US-Aktien | 60 s | freiwillig, eigener Schlüssel |
| Frankfurter `v1` | EZB-Referenzkurse | 3 h | kostenlos, ohne Schlüssel, täglich |

Bei Ausfall wird der letzte bekannte Kurs geliefert und in der Oberfläche als veraltet gekennzeichnet. Ein anderer Anbieter lässt sich in `providers.ts` ergänzen, die Anwendung merkt davon nichts.

## Kursalarme

`pg_cron` ruft den Kursdienst werktags von 6 bis 21:59 Uhr UTC alle 15 Minuten auf. Jedes Symbol wird je Lauf höchstens einmal abgefragt. Ein Alarm löst nur mit frischem Kurs in der Währung der Aktie aus. `trigger_alert` setzt den Auslösezeitpunkt in einem Schritt, deshalb kann derselbe Alarm nicht zweimal auslösen. Fehlgeschlagene E-Mails werden bis zu fünfmal wiederholt, `Idempotency-Key` verhindert dabei doppelten Versand. Nach „Erneut aktivieren“ wird der Alarm erst scharf, wenn der Kurs die Grenze wieder verlassen hat.

Ab 5.16 hat `alerts` zwei Spalten mehr: `paused` (vorübergehend stumm) und `channel` (`mail`, `push`, `both`, leer = Einstellung des Kontos). `open_alerts` lässt pausierte Alarme aus und gibt den geltenden Weg mit, `trigger_alert` prüft beides im selben Schritt noch einmal. Der Kursdienst `market` brauchte dafür keine Änderung. Kennt die Datenbank die Spalten noch nicht, lädt `extras()` ohne sie und meldet `alertExtras: false`; Pausieren und Nachrichtenweg fehlen dann in der Oberfläche.

**Im Chart:** `StockChart` zeichnet die Alarme bei jedem Öffnen aus der Datenbank, der Chart merkt sich selbst nichts. Entwurf und Auswahl liegen in `StockChart`, deshalb zeigen Linie und Eingabefeld (`AlertForm`) immer denselben Wert. `LineChart` rechnet die Höhe des Zeigers mit derselben Skala um, mit der es Kurve und Achse zeichnet; `roundLevel` in `src/core/alerts.ts` rundet höchstens um einen halben Bildpunkt oder Cent. Gewählt wird der Wert beim Drücken, weil Browser den Klick auf ganze Bildpunkte runden. Adressen: `#/charts/SYMBOL/alarm` öffnet das Formular, `#/charts/SYMBOL/alarm/KENNUNG` einen vorhandenen Alarm. Eine eigene Chartbibliothek war nicht nötig.

Geheimnisse der Funktion: `RESEND_API_KEY`, optional `ALERT_FROM` (Absender mit eigener, bei Resend bestätigter Domain).

## Einordnung und Zielgewichte

`securities` hat ab 5.6 vier freiwillige Spalten: `sector`, `country`, `asset_class` (leer = Vorschlag gilt) und `target_weight` in Prozent. Vorschläge werden nie gespeichert, sondern in `src/core/classify.ts` mit den eigenen Angaben zusammengeführt; so kann eine Quelle nichts überschreiben. Fehlen die Spalten noch, lädt `load()` ohne sie und meldet `classified: false`; kennt der Kursdienst `profile` noch nicht, liefert `profiles()` null. Beides zeigt die Oberfläche als Hinweis.

## Steuer und Jahresbericht

Ab 5.7 hat `securities` die Spalte `tax_class` und `tax_years` die Spalten `bank_loss_shares` und `bank_loss_other`, alle leer = es gilt die Berechnung. Neue gesetzliche Werte kommen als weitere Zeile in `LAW` (`src/core/tax.ts`), dazu Fundstelle und Prüfdatum in `SOURCES` und `CHECKED`. Der Druck nutzt eigene Farben im Block `@media print` in `src/theme.css`. Einen kostenlosen, verlässlichen Kalender für Zahltage und künftige Ex-Tage gibt es nicht: Bei Finnhub ist er kostenpflichtig.

## Depots, Konto und Sparpläne

`buildLedger(alle Buchungen einer Aktie, depot)` rechnet immer über alle Depots und wählt danach aus, weil Überträge Stücke verschieben. `useDepotView()` liefert die Daten für das gewählte Depot, `useDepot()` alle zusammen; `every` enthält immer alle Buchungen. Das Konto rechnet `src/core/cash.ts`, die Termine `src/core/plans.ts`. Eine Datenbank vor 5.5 erkennt `load()` und legt alles in ein Depot.

## Automatische Sicherung

`pg_cron` startet sonntags um 3:15 Uhr UTC `weekly_backup()`. Die Funktion sichert jedes nicht leere Depot, dessen letzte Sicherung älter als sechs Tage ist. Ein Test vergleicht den Inhalt mit der heruntergeladenen Datei: Wer `makeBackup` ändert, muss `build_backup` in einer neuen Migration angleichen. Vor dem Wiederherstellen rechnet `planRestore` aus, was hinzukommt. Die monatliche Erinnerung steht in `backupDue`, die Tage in `user_settings.prefs`.

## Betrieb auf dem Gerät (ab 5.8)

- **Service Worker** (`src/sw.js`): Der Build schreibt daraus `sw.js` mit der Liste aller Programmdateien und einer Prüfsumme (`vite.config.ts`). Er hält nur Programmdateien vor und fasst Anfragen an Supabase nicht an. Eine neue Version wird im Hintergrund geladen und wartet, bis „Neu laden“ gedrückt wird. Gesucht wird beim Start, bei der Rückkehr in die App und alle 30 Minuten.
- **Aktien-News** (`src/core/news.ts`, `src/ui/News.tsx`, Aktion `news` im Kursdienst): Yahoo-Suche nach Symbol, bei weniger als vier Treffern zusätzlich nach dem Firmennamen, für US-Aktien ergänzend Finnhub. Es bleiben nur Meldungen, die das Symbol tragen oder den Namen in der Überschrift nennen, höchstens zehn je Aktie und 30 Tage alt, nur https-Links. Zwischenspeicher zehn Minuten, auf Knopfdruck eine Minute. Abgefragt werden Bestand und Watchlist, höchstens 60 Symbole. Ein Kursdienst vor 6.2 kennt die Aktion nicht; die App sagt das. Das Antwortformat von Yahoo ist nicht amtlich dokumentiert.
- **Ereignisse im Depot** (`src/core/inbox.ts`, `src/ui/Inbox.tsx`): werden bei jedem Öffnen aus Alarmprotokoll, Sparplänen, Dividendenbuchungen und Sicherungen zusammengestellt, ohne eigene Tabelle. Zuletzt gelesen steht nur auf dem Gerät (`stockwatch.gelesen`) und verschwindet beim Abmelden. Ohne diesen Eintrag zählen die letzten sieben Tage als neu. Ab vier Dividenden an einem Erfassungstag entsteht eine Sammelmeldung.
- **Letzter Stand** (`src/data/offline.ts`): legt jede erfolgreiche Antwort von Depot, Kursen, Verläufen und Einstellungen in der IndexedDB `stockwatch-offline` ab, getrennt je Konto. Ohne Verbindung kommt dieser Stand mit Datum, Kurse gelten als veraltet, jeder schreibende Aufruf wird abgelehnt. Sobald der Server wieder antwortet, wird alles neu geladen. Die Daten liegen unverschlüsselt im Browserspeicher des Geräts und verschwinden beim Abmelden, nach 60 Tagen ohne Nutzung und beim Wechsel des Kontos.
- **Abgelaufene Anmeldung ohne Internet:** Supabase kann sie dann nicht erneuern. Gezeigt wird der letzte Stand des Kontos, dessen Anmeldung auf dem Gerät liegt. Lesen vom Server geht damit nicht.
- **Push:** `push_config` enthält das Schlüsselpaar, das der Kursdienst beim ersten Aufruf selbst erzeugt; lesbar ist es nur für ihn. `push_subscriptions` enthält höchstens zehn Geräte je Konto. Verschlüsselt wird nach RFC 8291, ausgewiesen nach RFC 8292, ohne zusätzliche Bibliothek. Der Kursdienst sendet nur an die Push-Dienste von Apple, Google, Mozilla und Microsoft. Je Auslösung gibt es eine Push-Nachricht. Ist nur Push gewählt und kein Gerät erreichbar, geht die E-Mail als Ersatz hinaus.
- **Fehlerprotokoll:** `client_errors` nimmt Zeitpunkt, Version, Bereich, Meldung, Programmstelle und Browser auf. `src/core/errors.ts` entfernt vor dem Senden Zahlen, Texte in Anführungszeichen, Adressen sowie alle Aktien-, Symbol- und Depotnamen des Nutzers, die Datenbank entfernt Ziffern ein zweites Mal. Höchstens 10 Einträge je Sitzung und 50 am Tag. Einträge verschwinden nach 30 Tagen (Zeitplan `stockwatch-fehler`).
- **Nachladen:** Auswertung, Import, Einstellungen, Depots und die Demo sind eigene Dateien und kommen erst beim Öffnen.

Der für das Konto gewählte Weg für Kursalarme, die Geräte und das Fehlerprotokoll gehören nicht zur Sicherung.

## CSV-Import

`src/core/csvImport.ts` liest, erkennt und prüft, `src/pages/Import.tsx` zeigt. Ein neuer Broker ist ein Eintrag in `PROFILES`. Jede Zeile erhält eine Kennung aus ihrem unveränderten Inhalt (`import_ref`), die je Konto eindeutig ist. Geschrieben wird über `import_data`, ganz oder gar nicht.

Zeilen, die nur zusammen einen Sinn ergeben, deutet `settle()`: Umzug zwischen Verwahrstellen, Buchung mit Gegenbuchung, Gratisaktien, Zusammenlegung mit neuer ISIN und stornierte Zahlungen. ISINs, die die Suche der Kursquelle nicht kennt, stehen in `KNOWN`; sonst wird über den Namen gesucht und der Treffer nur vorgeschlagen.

## Sicherheit

- Jede Zeile gehört einem Konto. Zugriffsregeln (Row Level Security) prüfen das in der Datenbank, nicht in der Oberfläche.
- Anmeldung in zwei Schritten: Jede für Nutzer erreichbare Tabelle hat zusätzlich die einschränkende Regel `mfa_gate`. Ist ein Code eingerichtet, gibt die Datenbank ohne ihn keine Zeile heraus. **Neue Tabellen brauchen diese Regel auch**, ein Test prüft das. `depot_version` meldet dann `MFA_REQUIRED`, damit ältere Anmeldungen nach dem Code gefragt werden und kein leeres Depot zeigen. Der Kursdienst antwortet ohne Code mit 403. Alarmlauf und Zeitplan arbeiten mit eigenem Schlüssel und sind nicht betroffen.
- Im Browser liegt nur der öffentliche Schlüssel. Geheime Schlüssel gibt es ausschließlich im Kursdienst.
- Der Kursdienst antwortet nur angemeldeten Nutzern und nimmt nur geprüfte Symbole an.
- Daten werden als Text ausgegeben, CSV-Felder gegen Formel-Einschleusung geschützt.
- Die Anmeldung wird wie bei Supabase üblich im Browserspeicher gehalten. Auf fremden Geräten abmelden.
- Daten sind verschlüsselt übertragen, für den Betreiber des Supabase-Projekts aber lesbar.

**Ab 5.12:**

- **Content-Security-Policy:** `vite.config.ts` schreibt sie beim Bauen in die Seite. Erlaubt sind nur eigene Dateien und das eigene Supabase-Projekt; das kleine Skript in `index.html` ist über seine Prüfsumme freigegeben. Wer einen neuen fremden Server anspricht, muss ihn dort eintragen.
- **Einbetten:** GitHub Pages erlaubt keine eigenen Header. In einem fremden Rahmen startet `src/main.tsx` die App deshalb nicht.
- **Überall abmelden:** `signOutEverywhere()` in `src/data/signOut.ts`. Schon ausgegebene Zugänge gelten bei Supabase noch bis zu ihrem Ablauf, üblich ist eine Stunde.
- **Mengengrenzen:** Trigger `guard_amount` prüft nur beim Anlegen, je Konto 2.000 Aktien, 50.000 Buchungen, 1.000 Alarme, 50 Depots, 20.000 Kontobewegungen, 500 Sparpläne, 20.000 Spartermine.
- **Kursdienst:** `use_market` zählt je Konto, höchstens 300 Aufrufe und 10.000 Symbole je Minute und 20.000 Aufrufe je Tag. Fehlt die Funktion oder ist sie gestört, wird nicht gesperrt. Anfragen über 100 kB werden abgelehnt.
- **Anmeldung im Gerätespeicher:** immer über `SESSION_KEY`, weil andere Seiten derselben Adresse eigene Anmeldungen ablegen können.

**Ab 5.13:**

- **Registrierung:** Supabase ruft vor jedem neuen Konto `check_invite` auf. Codes liegen nur als Prüfwert in `invite_codes`. Im Dashboard angelegte Konten laufen nicht über diese Prüfung.
- **Suchmaschinen:** `noindex` steht in `index.html`. Eine `robots.txt` wirkt in einem Unterordner nicht.
- **Öffentliche Seiten:** Impressum, Datenschutz, Nutzungshinweise in `src/pages/Info.tsx`, die Hilfe in `src/pages/Help.tsx` mit den Texten aus `src/core/faq.ts`, auch ohne Anmeldung. Ändert sich, was gespeichert oder an wen übermittelt wird, muss die Datenschutzseite mitgeändert werden.
- **Märkte im Fußbereich:** `src/core/markets.ts`. Indizes in Punkten, ohne Kauf, Beobachten und Alarm.

**Adminbereich (ab 5.14):**

- **Wer:** Rolle `admin` in `user_access`. Ohne Zeile dort ist ein Konto ein normaler Nutzer mit vollem Zugang.
- **Eigene Anmeldung:** `admin_ok()` verlangt einen Code aus der Authenticator-App, der höchstens eine Stunde alt ist. Den Zeitpunkt liefert der Anmeldedienst im Token (`amr`). Jede Funktion `admin_…` ruft zuerst `admin_guard()` auf; die Oberfläche blendet nur aus. **Neue Funktionen brauchen das auch**, ein Test vergleicht die Liste.
- **Rechte:** Gesperrt oder abgelaufen heißt keine Zeile (`access_gate`), nur lesen heißt jede Änderung wird abgelehnt (`guard_write`). Neue Nutzertabellen brauchen beides.
- **Passwort setzen und Konto löschen** laufen über `market`, weil nur dort der geheime Schlüssel liegt. Ob es erlaubt ist, entscheidet `admin_claim` mit dem Token des Aufrufers. Adminkonten sind ausgenommen.
- **Grenze der Rechte:** Wer Zugang zum Supabase-Projekt hat, steht über allem hier.

## Bekannte Einschränkungen

- Bearbeiten nur mit Internetverbindung
- Bezugsrechte, Abspaltungen, Fusionen und Depotüberträge werden nicht unterstützt
- Eine Aktie je Börsensymbol; dieselbe Aktie an zwei Börsen sind zwei Einträge
- Währungen ohne EZB-Kurs brauchen einen eigenen Umrechnungskurs beim Buchen und werden im Depotwert als fehlend gemeldet
- Kein Benutzerwechsel innerhalb eines Kontos, keine geteilten Depots

## Weiterentwicklung

```bash
npm test            # Rechenkern
npm run test:db     # benötigt PostgreSQL 14 oder neuer (initdb, pg_ctl)
npx playwright install chromium
npm run test:e2e    # benötigt zusätzlich PostgreSQL
npm run build:demo  # eine einzelne HTML-Datei mit erfundenen Daten
```

- Eine Rechenregel ändern: erst den Test in `tests/unit`, dann `src/core`. Bei der Buchungsreihenfolge auch `check_holdings` anpassen.
- Datenbank ändern: immer eine neue Datei in `supabase/migrations`, bestehende nie ändern.
- Neue Funktionen greifen über `useDepot()` auf die Daten zu, nie direkt auf Supabase.
