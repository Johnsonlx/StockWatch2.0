# Abschlussbericht StockWatch 5.16

Stand 29. Dezember 2026. „Bestätigt“ heißt: vom Nutzer im echten Betrieb gemeldet oder dort angesehen. „Getestet“ heißt: automatisch geprüft, mit nachgebildeten Kurs- und Mailanbietern.

## Ergebnis nach Bereich

| Bereich | Ergebnis |
|---|---|
| Anwendungsstart | Getestet und bestätigt. Die Seite läuft über GitHub Pages. |
| Frontend | Getestet: Navigation, Formulare, Filter, Fehlermeldungen, keine Konsolenfehler in allen Bedienungstests |
| Backend | Getestet: Abruf, Zwischenspeicher, Ausfall, Anmeldung, Alarmlauf. Bis Version 4.1 im echten Projekt bestätigt, Stand 4.3 dort noch nicht. |
| Datenbank | Getestet auf echtem PostgreSQL. Einrichtung bis 4.1 bestätigt. |
| Portfolioverwaltung | Getestet: Käufe, Teil- und Komplettverkauf, Gebühren, Währungen, Splits, Überverkauf unmöglich |
| Performanceberechnung | Getestet mit nachgerechneten Beispielen und Zufallsläufen |
| Kursdaten und APIs | Antwortformat von Yahoo Finance und EZB-Quelle an der echten Quelle angesehen. Ausfall und veraltete Kurse getestet. |
| Chartansicht | Getestet: gekaufte und nicht gekaufte Aktien, Suche nach Name und ISIN, neun Zeiträume, Zoom, Wechsel, fehlende Kurse. Mit echten Kursen noch offen. |
| Kursalarme | Getestet: auch bei geschlossener Anwendung, einmalige Auslösung, Wiederholung, Protokoll, Bearbeiten, Pausieren, Setzen und Ändern direkt im Chart. Alarmlauf bestätigt; Auslösung durch einen echten Kurs offen. |
| E-Mail-Versand | Testmail bestätigt. Alarm-Mail mit nachgebildetem Anbieter getestet. |
| Dividenden | Getestet: Renditen, Teilverkauf, Split, Währung, Doppelschutz |
| Benchmark | Getestet: gleicher Start, Einzahlungen ohne Einfluss, Dividenden, Währung, fehlende Daten |
| CSV-Import | Getestet mit selbst geschriebenen Beispielen für fünf Formate, dazu mit echten Dateien von Scalable Capital und Trade Republic. |
| Mehrere Depots | Getestet: FIFO je Depot, Übertrag, Auswahl, Import, Sicherung, Aktualisieren von 5.4 ohne veränderte Buchung. Im echten Projekt offen. |
| Verrechnungskonto | Getestet mit nachgerechneten Beispielen. Im echten Betrieb offen. |
| Sparpläne | Getestet: Termine, handelsfreie Tage, Bruchstücke, kein doppeltes Buchen auf zwei Geräten. Mit echten Kursen offen. |
| Risikokennzahlen | Getestet mit nachgerechneten Beispielen. Mit echten Kursen vom Nutzer angesehen, plausibel. |
| Branche, Land, Anlageklasse | Getestet: eigene Angaben bleiben, Vorschläge ergänzen. Land ohne Finnhub-Schlüssel nur von Hand. Im echten Projekt offen. |
| Zielgewichte | Getestet mit nachgerechneten Beispielen und Zufallsläufen. Im echten Betrieb offen. |
| Verlusttöpfe, Teilfreistellung | Getestet mit nachgerechneten Beispielen, Regeln an amtlichen Quellen geprüft. Vergleich mit einer echten Steuerbescheinigung offen. |
| Jahresbericht | Getestet: gleiche Summen wie in der App, Druckansicht. Druck am iPhone offen. |
| Dividendenvorschau, Termine | Getestet. Quartalstermine nur mit eigenem Finnhub-Schlüssel, damit noch nicht geprüft. |
| Anmeldung in zwei Schritten | Getestet mit echten zeitbasierten Codes gegen einen nachgebildeten Anmeldedienst; die Sperre selbst auf echtem PostgreSQL. Im echten Projekt offen. |
| Automatische Sicherung | Getestet mit echtem Zeitplaner (pg_cron): Inhalt wie die Datei, die letzten acht, Wiederherstellen mit Vorschau. Im echten Projekt offen. |
| Start vom Symbol, Offline-Ansicht | Getestet in Chromium: letzter Stand mit Datum, Buchen gesperrt, abgelaufene Anmeldung, Löschen beim Abmelden. Auf echten Geräten offen. |
| Push | Getestet: Verschlüsselung am Beispiel der Norm, Versand an einen nachgebildeten Push-Dienst, Ersatz per E-Mail. Testnachricht auf einem echten iPhone vom Nutzer bestätigt. |
| Hinweis auf neue Version | Getestet: erscheint, Neuladen wechselt, alte Dateien verschwinden |
| Fehlerprotokoll | Getestet: ohne Beträge und Namen, begrenzt, nach 30 Tagen leer |
| Sicherheit | Getestet: fremde Daten unsichtbar, Serverfunktionen gesperrt, keine Schlüssel in der Auslieferung, `npm audit` ohne Fund |
| Hilfe | Getestet: 28 Fragen in fünf Themen, Suche, Tastatur, direkter Link zu einer Frage |
| Bedienelemente | Getestet: jeder Knopf auf 16 Seiten am PC und am Smartphone, jeder interne Link |
| Barrierefreiheit | Automatisch geprüft (axe-core, WCAG 2.2 AA) ohne Fund. Mit einem echten Vorleseprogramm nicht geprüft. |
| Responsive Design | Getestet auf 18 Bildschirmgrößen in Chromium und 11 in WebKit, alle Bedienungstests in Chromium, Firefox und WebKit. Echte Geräte offen. |
| Design | Getestet: Hell, Alternativ und Dunkel auf 12 Ansichten, je 1.107 Texte gegen ihren Hintergrund gemessen, Umschalten, Speichern, reduzierte Bewegung. Beschreibung in [DESIGN](DESIGN.md) |
| Tests | 443 von 443 bestanden, siehe [TESTBERICHT](TESTBERICHT.md) |
| Bekannte Einschränkungen | siehe unten |

## Einstufung der vorhandenen Funktionen vor Version 4.3

| Funktion | Einstufung | Ursache und Maßnahme |
|---|---|---|
| Portfolio, Buchungen, Auswertung, Watchlist | Funktioniert korrekt | keine Änderung |
| Aufteilung, Startseite, Tagesbewegungen, Mini-Kurven, Privatmodus | Funktioniert korrekt | keine Änderung |
| Marktvergleich, Dividenden, CSV-Import | Funktioniert korrekt, Praxistest offen | Dividende je Aktie ergänzt |
| Aktienchart | Funktioniert teilweise | nur für Aktien mit Eintrag erreichbar. Jetzt eigener Reiter für jede Aktie. |
| Kursalarme | Funktioniert teilweise | kein Bearbeiten, kein Protokoll, neue Aktien landeten ungefragt auf der Watchlist. Alles behoben. |
| Sparer-Pauschbetrag | Funktioniert teilweise | Freistellungsaufträge und Quellensteuer fehlten. Ergänzt. |
| Aktiensuche | Fehlerhaft | Schnelles Auswählen übernahm den getippten Text als Symbol. Behoben. |

Die Einstufung der ursprünglichen Dateien (Version 1 bis 3) mit 17 nachgewiesenen Fehlern steht in [ANALYSE](ANALYSE.md).

## Umgesetzte Architekturentscheidung

Die bestehende Architektur bleibt: ein Rechenkern, eine Datenschnittstelle, ein Kursdienst. `src/ui/StockChart.tsx` ist der einzige Aktienchart und wird im Reiter Charts und auf jeder Aktienseite verwendet. Unterschiede entstehen nur durch vorhandene Buchungen.

## Bewertung der Kursquellen

| Kriterium | Yahoo Finance (gewählt) | Finnhub (Reserve) |
|---|---|---|
| Börsen | weltweit, auch Xetra und London | kostenlos nur USA |
| Historie | Tageskurse seit Börsengang, Tagesverlauf | im kostenlosen Zugang nicht genutzt |
| Aktualität | je nach Börse etwa 15 Minuten verzögert | USA nahezu aktuell |
| Währung, Splits, Dividenden | enthalten | nicht enthalten |
| Kosten | keine | keine |
| Zuverlässigkeit | inoffiziell, kann ohne Ankündigung ausfallen | offiziell, Schlüssel nötig |

### Prüfung einer zweiten Quelle für Xetra (28. Dezember 2026)

| Anbieter | Xetra kostenlos | Grenze kostenlos | Historie kostenlos | Günstigster passender Tarif |
|---|---|---|---|---|
| Twelve Data | nein, erst ab „Grow“, dort Tagesschlusskurse | 800 Abrufe am Tag, 8 je Minute | US-Aktien | 29 $ im Monat |
| EODHD | laut Anbieterseiten ja, nicht selbst ausprobiert | 20 Abrufe am Tag | 1 Jahr | 19,99 $ im Monat |
| Alpha Vantage | vermutlich (`SAP.DEX`), nicht vom Anbieter bestätigt | 25 Abrufe am Tag | letzte 100 Tage | nicht geprüft |

Entscheidung: nichts eingebaut. Kein kostenloser Zugang ersetzt Yahoo für ein ganzes Depot. EODHD käme als Notreserve für einen Schlusskurs je Aktie und Tag infrage, für bis zu 20 Aktien und mit eigenem Konto. Bis dahin bleibt bei einem Ausfall der letzte Kurs mit Datum stehen.

Ein Wechsel betrifft nur `supabase/functions/market/providers.ts`.

## Schlüssel und Umgebungsvariablen

| Name | Ort | Geheim | Zweck |
|---|---|---|---|
| `VITE_SUPABASE_URL` | GitHub, Actions-Variablen | nein | Adresse des Projekts |
| `VITE_SUPABASE_KEY` | GitHub, Actions-Variablen | nein | öffentlicher Schlüssel |
| `RESEND_API_KEY` | Supabase, Edge Functions, Secrets | **ja** | E-Mail-Versand |
| `ALERT_FROM` | Supabase, Secrets | nein | Absender mit eigener Domain, freiwillig |
| `FINNHUB_API_KEY` | Supabase, Secrets | **ja** | Reserve für US-Kurse, freiwillig |
| `ALLOWED_ORIGIN` | Supabase, Secrets | nein | erlaubt nur die eigene Seite, freiwillig |

Den Schlüssel zwischen Zeitplan und Kursdienst erzeugt die Datenbank selbst.

## Offen

- Depots, Verrechnungskonto und Sparpläne im echten Betrieb
- Anmeldung in zwei Schritten, automatische Sicherung und Quellenanzeige im echten Supabase-Projekt
- Alarm an einem Handelstag mit echtem Kurs
- CSV-Export des eigenen Brokers
- Charts, Marktvergleich und Dividendenrendite mit echten Kursen ansehen
- Abgleich zwischen zwei echten Geräten, Firefox, Safari auf echtem iPhone

## Bekannte Einschränkungen

- Fällt Yahoo Finance aus, bleiben die letzten Kurse als veraltet gekennzeichnet; Alarme lösen nicht aus.
- Alarme werden werktags alle 15 Minuten geprüft, kurze Ausschläge können unbemerkt bleiben.
- Die ISIN-Suche liefert teils nur eine ausländische Börse, manche ISIN kennt die Quelle nicht.
- Freibetrag und Kennzahlen sind Orientierung, keine Steuer- oder Anlageberatung.
