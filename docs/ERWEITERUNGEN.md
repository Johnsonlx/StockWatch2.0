# Erweiterungen 4.1 und 4.2

Bestandsaufnahme, Umsetzungskonzept und Ergebnis zu den zehn Anforderungen. Stand 26. Dezember 2026.

## 1. Bestandsaufnahme vor der Erweiterung

| Vorhanden | Folge für die Umsetzung |
|---|---|
| Buchungsjournal, alle Werte werden berechnet | Neue Auswertungen lesen dieselben Buchungen, nichts wird doppelt gespeichert |
| Tagesreihe und zeitgewichtete Rendite | Grundlage des Marktvergleichs, keine zweite Berechnung |
| Dividende als Buchungsart mit Brutto, Steuer, Währung | Nur Auswertung und Doppelschutz ergänzt |
| Kauflimit und Verkaufsziel an der Aktie | Alarme verweisen darauf, statt eigene Kopien anzulegen |
| Import ganz oder gar nicht mit eindeutiger Kennung | CSV-Import nutzt denselben Weg |
| Hinweis auf die größte Position | in die Aufteilung überführt |

Erkannte Risiken: inoffizielle Kursquelle, mehrdeutige Zahlen- und Datumsformate in CSV-Dateien, doppelte E-Mails bei Abbrüchen, scheinbar genaue Steuer- oder Vergleichszahlen bei lückenhaften Daten.

## 2. Bewertung je Anforderung

| Funktion | Datenquelle | Datenbank | Externe Dienste | Zusätzliche Abfragen |
|---|---|---|---|---|
| Depot-Aufteilung | vorhandene Kurse und EZB-Kurse | keine | keine | keine |
| Startseite straffen | vorhanden | keine | keine | keine |
| Tagesbewegungen | vorhandene Kurse | keine | keine | keine |
| Privatmodus | keine | keine, Schalter je Gerät | keine | keine |
| Marktvergleich | Historie des Vergleichswerts | `user_settings` | Yahoo Finance | erst beim Öffnen, 6 Stunden zwischengespeichert |
| Dividenden | Buchungen, Ex-Tage der Kursquelle | keine | Yahoo Finance | keine, Teil der Historie |
| Sparer-Pauschbetrag | Buchungen, eigene Angaben | `tax_years` | keine | erst beim Öffnen |
| CSV-Import | Datei im Browser | Zuordnungen in `user_settings` | Suche bei Yahoo Finance | je neuer Aktie eine Suche und ein Kurs |
| Kursalarme | Kurse | `alerts`, `alert_config` | Supabase-Zeitplan, Resend | je Lauf ein Kurs pro Aktie mit aktivem Alarm |
| Mini-Kurven | bereits geladene Historie | keine | keine | keine |

### Bewusste Abweichungen

- **S&P 500, MSCI World:** Vergleich mit thesaurierenden ETFs in Euro statt mit den Indizes. Die üblichen Indexstände enthalten keine Dividenden und stehen in Dollar, der Vergleich wäre schief.
- **Freibetrag:** Verlustüberhang wird nicht mit Dividenden verrechnet, weil das für Aktienverluste derzeit nicht zulässig ist.
- **Sortierung der Aufteilung:** Anteil und Positionswert ergeben dieselbe Reihenfolge. Wählbar sind größter oder kleinster Anteil zuerst und Name.
- **Erneut aktivierte Alarme** werden erst scharf, wenn der Kurs die Grenze verlassen hat. Sonst käme sofort die nächste E-Mail.

## 3. Übergreifende Anforderungen

| Anforderung | Umsetzung |
|---|---|
| Gemeinsame Datenbasis | alle Seiten lesen über `useDepot()` und `useExtras()` |
| Änderungen nachvollziehbar | Tabelle `transaction_log`: jede geänderte oder gelöschte Buchung mit alten Werten, Wiederherstellen unter Buchungen. Aufgezeichnet wird ab dem Einspielen. |
| Bestehende Buchungen unverändert | Migrationen legen nur neue Tabellen und Funktionen an, der Import fügt nur hinzu |
| Wenig Abfragen | Abgleich alle 30 Sekunden prüft nur eine Kennung (`depot_version`) und lädt bei Änderungen neu |
| CSV sicher | Verarbeitung nur im Browser, höchstens 15 MB und 10.000 Zeilen, Anzeige als Text, Prüfung in Oberfläche und Datenbank, Schutz vor Formeln beim Export |
| Schlüssel | Resend- und Serverschlüssel liegen nur in Supabase |
| E-Mail-Adressen | je Konto eine geprüfte Adresse, nur für dieses Konto lesbar, Testmail höchstens einmal je Minute |

Messung mit 40 Aktien und 3.000 Buchungen in der Testumgebung: Depotwert und Verlauf nach rund 1 Sekunde sichtbar, Sortieren, Zeitraum und Privatmodus rund 0,1 Sekunden. Abgleich vorher 10 Abfragen je Minute mit allen Buchungen, jetzt 2 mit wenigen Zeichen. Im echten Netz kommt die Antwortzeit von Supabase und Yahoo hinzu.

## 4. Datenbankänderungen

| Datei | Inhalt |
|---|---|
| `20261226200000_erweiterungen.sql` | `user_settings`, `tax_years`, `alerts`, `alert_config` und Funktionen für den Alarmlauf |
| `20261226210000_verlauf.sql` | `transaction_log`, `depot_version`, Auslöser für den Änderungsverlauf |
| `20261226220000_alarmprotokoll.sql` | `alert_events`, `alert_runs`, Freistellungsaufträge und Quellensteuer in `tax_years` |
| `20270102100000_alarmstatus.sql` | Alarme pausieren, Nachrichtenweg je Alarm (ab 5.16) |
| `alarme-einschalten.sql` | Zeitplan, nur für E-Mail-Alarme |

## 5. Dienste, Kosten und Grenzen

Stand der Preisangaben: Dezember 2026, ohne Gewähr.

| Dienst | Kostenloser Umfang | Geschätzter Bedarf |
|---|---|---|
| Supabase Free | 500.000 Funktionsaufrufe im Monat, 500 MB Datenbank, 5 GB Datenverkehr; Projekte pausieren nach einer Woche ohne Aktivität | Alarme rund 1.400 Aufrufe im Monat, geöffnete App rund 30 je Stunde |
| Resend Free | 3.000 E-Mails im Monat, höchstens 100 am Tag; ohne eigene Domain nur an die Adresse des Resend-Kontos | je Auslösung eine E-Mail |
| GitHub Pages und Actions | für öffentliche Projekte kostenlos | je Änderung ein Lauf |
| Yahoo Finance | kostenlos, **inoffiziell**, Grenzen nicht veröffentlicht | Kurse 60 Sekunden, Historie 6 Stunden zwischengespeichert |
| Frankfurter (EZB) | kostenlos | 3 Stunden zwischengespeichert |

Im privaten Gebrauch ist mit keinen zusätzlichen Kosten zu rechnen. Größtes Risiko ist ein Ausfall oder eine Änderung bei Yahoo Finance. Dann bleiben die letzten Kurse als veraltet gekennzeichnet, Alarme lösen nicht aus.

## 6. Einschränkungen

- Kursalarme prüfen werktags alle 15 Minuten; kurze Ausschläge und Wochenenden (Kryptowährungen) werden nicht erfasst.
- Die Währungsaufteilung kennt nur die Handelswährung, nicht den Inhalt von Fonds.
- ISIN-Suche liefert teils eine ausländische Börse. Die Zuordnung ist deshalb im Import sichtbar und änderbar.
- Der Freibetrag ist eine Orientierung, keine Steuerberechnung.

Tests und offene Prüfungen: [TESTBERICHT](TESTBERICHT.md)
